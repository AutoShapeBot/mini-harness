import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRuntime } from '../src/runtime.ts';
import { createLocalExecutor } from '../src/adapters/executor-local.ts';
import { createMemoryStore } from '../src/adapters/store-memory.ts';
import { createJsonlStore } from '../src/adapters/store-jsonl.ts';
import { createBuiltinTools } from '../src/tools/builtin.ts';
import { createToolHost } from '../src/tools/registry.ts';
import type { AgentEvent, ChatMessage, Llm, ToolSchema } from '../src/contracts.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FIXED_ORDERS = `export function totalRevenue(orders) {
  let total = 0;
  for (const o of orders) {
    if (o.status === 'paid') {
      total += o.amount;
    }
  }
  return total;
}
`;

function toolCall(id: string, name: string, args: Record<string, unknown>): ChatMessage {
  return {
    role: 'assistant',
    content: null,
    tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  };
}

async function makeWorkspace(): Promise<string> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mh-test-'));
  await fs.cp(path.join(ROOT, 'workspace'), tmp, { recursive: true });
  return tmp;
}

test('最小循环：假模型按脚本修好 orders.js 并通过测试', async () => {
  const tmp = await makeWorkspace();

  const script: ChatMessage[] = [
    toolCall('c1', 'run_command', { command: 'node --test' }),
    toolCall('c2', 'read_file', { path: 'orders.js' }),
    toolCall('c3', 'write_file', { path: 'orders.js', content: FIXED_ORDERS }),
    toolCall('c4', 'run_command', { command: 'node --test' }),
    { role: 'assistant', content: '已修复 orders.js 的赋值 bug，并重新运行测试确认全部通过。' },
  ];
  let seenTools: ToolSchema[] | undefined;
  const seenRequests: ChatMessage[][] = [];
  const fakeLlm: Llm = async (messages, options) => {
    seenTools = options?.tools;
    seenRequests.push(messages);
    const next = script.shift();
    if (!next) throw new Error('假模型脚本已经用完');
    return { message: next, usage: { prompt_tokens: 10, completion_tokens: 5 } };
  };

  const store = createMemoryStore();
  const rt = createRuntime({
    llm: fakeLlm,
    executor: createLocalExecutor(tmp),
    store,
    config: { workspaceDir: tmp, dataDir: path.join(tmp, 'data'), maxSteps: 8 },
  });

  const meta = await rt.sessions.create({ title: '修好 orders.js' });
  const live: AgentEvent[] = [];
  rt.subscribe(meta.id, (event) => live.push(event));
  const r = await rt.run(meta.id, '修好 orders.js');

  assert.equal(r.ok, true);
  assert.equal(r.status, 'ok');
  assert.equal(r.steps, 5);
  assert.match(r.answer, /已修复/);
  assert.equal(r.usage.prompt_tokens, 50);

  // 配置装配出 4 个内置工具，schema 顺序与默认配置一致
  assert.equal(seenTools?.length, 4);
  assert.deepEqual(
    seenTools?.map((schema) => schema.function.name),
    ['list_files', 'read_file', 'write_file', 'run_command'],
  );

  // 上下文管线：第一条请求 = system + user
  const firstRequest = seenRequests[0];
  assert.deepEqual(firstRequest.map((m) => m.role), ['system', 'user']);
  assert.equal(firstRequest[1].content, '修好 orders.js');

  // 文件真的被改了，且行为正确
  const mod = await import(pathToFileURL(path.join(tmp, 'orders.js')).href);
  assert.equal(mod.totalRevenue([{ status: 'paid', amount: 5 }, { status: 'pending', amount: 7 }]), 5);
  assert.equal(await fs.readFile(path.join(tmp, 'orders.js'), 'utf8'), FIXED_ORDERS);

  // 事件日志：落盘（memory store）+ seq 单调 + 结构完整
  const stored = await store.read(meta.id);
  assert.equal(stored[0].type, 'session.created');
  assert.equal(stored.length, live.length + 1);
  assert.deepEqual(stored.map((event) => event.seq), stored.map((_, i) => i + 1));
  assert.deepEqual(
    live.slice(0, 4).map((event) => event.type),
    ['turn.started', 'step.started', 'assistant.message', 'tool.call'],
  );
  const last = stored.at(-1);
  if (!last || last.type !== 'turn.finished') throw new Error('最后一个事件应为 turn.finished');
  assert.equal(last.status, 'ok');
  const toolResults = stored.filter((event) => event.type === 'tool.result');
  const lastResult = toolResults.at(-1);
  if (!lastResult || lastResult.type !== 'tool.result') throw new Error('缺少 tool.result 事件');
  assert.match(lastResult.result, /pass 2/);
});

test('工具不抛异常：越界路径、危险命令、坏参数都变成"错误：…"文本', async () => {
  const tmp = await makeWorkspace();
  const host = createToolHost(
    createBuiltinTools(['list_files', 'read_file', 'write_file', 'run_command'], {
      executor: createLocalExecutor(tmp),
    }),
  );

  const a = await host.run('read_file', JSON.stringify({ path: '../package.json' }));
  assert.match(a, /^错误：路径越界/);

  const b = await host.run('run_command', JSON.stringify({ command: 'rm -rf /' }));
  assert.match(b, /^错误：命令被安全带拦截/);

  const c = await host.run('no_such_tool', '{}');
  assert.match(c, /^错误：没有名为/);

  const d = await host.run('read_file', '{not json');
  assert.match(d, /^错误：参数不是合法 JSON/);

  const e = await host.run('read_file', JSON.stringify({}));
  assert.match(e, /^错误：缺少 path 参数/);
});

test('停止条件失效时，步数上限兜底', async () => {
  const tmp = await makeWorkspace();
  const alwaysCall: Llm = async () => ({
    message: toolCall('c', 'list_files', {}),
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });

  const rt = createRuntime({
    llm: alwaysCall,
    executor: createLocalExecutor(tmp),
    store: createMemoryStore(),
    config: { workspaceDir: tmp, dataDir: path.join(tmp, 'data'), maxSteps: 3 },
  });

  const meta = await rt.sessions.create();
  const r = await rt.run(meta.id, '永远停不下来');
  assert.equal(r.ok, false);
  assert.equal(r.status, 'max_steps');
  assert.equal(r.steps, 3);
  assert.match(r.answer, /达到最大步数 3/);
  assert.equal(r.usage.prompt_tokens, 3);

  const events = await rt.readEvents(meta.id);
  assert.equal(events.filter((event) => event.type === 'step.started').length, 3);
});

test('会话日志落 JSONL：新 runtime 从磁盘恢复会话，并在此基础上继续多轮', async () => {
  const tmp = await makeWorkspace();
  const sessionsDir = path.join(tmp, 'data', 'sessions');
  const store = createJsonlStore(sessionsDir);

  const replies = ['第一轮答复', '第二轮答复'];
  const captured: ChatMessage[][] = [];
  let turn = 0;
  const fakeLlm: Llm = async (messages) => {
    captured.push(messages);
    return { message: { role: 'assistant', content: replies[turn++] }, usage: { prompt_tokens: 2, completion_tokens: 1 } };
  };
  const base = { workspaceDir: tmp, dataDir: path.join(tmp, 'data') };

  const rt1 = createRuntime({ llm: fakeLlm, executor: createLocalExecutor(tmp), store, config: base });
  const meta = await rt1.sessions.create({ title: '多轮' });
  const r1 = await rt1.run(meta.id, '你好');
  assert.equal(r1.answer, '第一轮答复');

  // 全新的 runtime（模拟进程重启）：只凭同一份 JSONL 存储打开旧会话
  const rt2 = createRuntime({ llm: fakeLlm, executor: createLocalExecutor(tmp), store, config: base });
  const opened = await rt2.sessions.open(meta.id);
  assert.equal(opened.turns, 1);
  assert.equal(opened.status, 'ok');

  const r2 = await rt2.run(meta.id, '继续');
  assert.equal(r2.answer, '第二轮答复');
  assert.equal(r2.usage.prompt_tokens, 2);

  // 第二轮发给模型的 messages 必须包含第一轮历史
  const lastRequest = captured.at(-1);
  if (!lastRequest) throw new Error('没有捕获到第二轮请求');
  assert.deepEqual(lastRequest.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  assert.equal(lastRequest[1].content, '你好');
  assert.equal(lastRequest[2].content, '第一轮答复');

  const raw = await fs.readFile(path.join(sessionsDir, `${meta.id}.jsonl`), 'utf8');
  const lines = raw
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as AgentEvent);
  assert.deepEqual(lines.map((event) => event.seq), lines.map((_, i) => i + 1));
  assert.equal(lines.at(-1)?.type, 'turn.finished');
});

test('配置驱动注册：配置文件决定装入哪些工具、上下文 stage 与步数上限', async () => {
  const tmp = await makeWorkspace();
  await fs.writeFile(path.join(tmp, 'AGENTS.md'), '这个项目只允许用中文回答。\n', 'utf8');

  const cfgPath = path.join(tmp, 'harness.config.json');
  await fs.writeFile(
    cfgPath,
    JSON.stringify({ maxSteps: 5, tools: ['list_files', 'read_file'], context: ['system', 'agents_md'] }),
    'utf8',
  );

  let seenTools: ToolSchema[] | undefined;
  let seenMessages: ChatMessage[] | undefined;
  const fakeLlm: Llm = async (messages, options) => {
    seenMessages = messages;
    seenTools = options?.tools;
    return { message: { role: 'assistant', content: '收到' }, usage: { prompt_tokens: 3, completion_tokens: 1 } };
  };

  const rt = createRuntime({
    configFile: cfgPath,
    llm: fakeLlm,
    executor: createLocalExecutor(tmp),
    store: createMemoryStore(),
    config: { workspaceDir: tmp, dataDir: path.join(tmp, 'data') },
  });
  const info = rt.info();
  assert.deepEqual(info.tools, ['list_files', 'read_file']);
  assert.deepEqual(info.context, ['system', 'agents_md']);
  assert.equal(info.maxSteps, 5);

  const meta = await rt.sessions.create();
  const r = await rt.run(meta.id, '打个招呼');
  assert.equal(r.answer, '收到');

  // 禁用的工具不会出现在模型可见的 schemas 里
  assert.deepEqual(seenTools?.map((schema) => schema.function.name), ['list_files', 'read_file']);

  // AGENTS.md stage 生效：system 之后紧跟一条带项目说明的 system 消息，然后才是 user
  assert.equal(seenMessages?.[0].role, 'system');
  assert.match(String(seenMessages?.[1].content), /只允许用中文回答/);
  assert.equal(seenMessages?.[2].role, 'user');

  // 配置里写了未知工具 → 启动即失败（fail fast）
  const badPath = path.join(tmp, 'bad.config.json');
  await fs.writeFile(badPath, JSON.stringify({ tools: ['nope'] }), 'utf8');
  assert.throws(
    () =>
      createRuntime({
        configFile: badPath,
        llm: fakeLlm,
        executor: createLocalExecutor(tmp),
        store: createMemoryStore(),
        config: { workspaceDir: tmp, dataDir: path.join(tmp, 'data') },
      }),
    /未知工具：nope/,
  );
});
