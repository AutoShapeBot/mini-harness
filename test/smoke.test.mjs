// 用"假模型"测 harness：不联网、不花钱、每次结果都一样。
// 这也是第 2 课"评测脚手架"的雏形：先能确定性测试，才谈得上调优。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createTools } from '../src/tools.js';
import { runAgent } from '../src/loop.js';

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

function toolCall(id, name, args) {
  return {
    role: 'assistant',
    content: null,
    tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  };
}

test('最小循环：假模型按脚本修好 orders.js 并通过测试', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mh-test-'));
  await fs.cp(path.join(ROOT, 'workspace'), tmp, { recursive: true });

  const script = [
    toolCall('c1', 'run_command', { command: 'node --test' }),
    toolCall('c2', 'read_file', { path: 'orders.js' }),
    toolCall('c3', 'write_file', { path: 'orders.js', content: FIXED_ORDERS }),
    toolCall('c4', 'run_command', { command: 'node --test' }),
    { role: 'assistant', content: '已修复 orders.js 的赋值 bug，并重新运行测试确认全部通过。' },
  ];
  let seenTools = null;
  const fakeLlm = async (messages, { tools } = {}) => {
    seenTools = tools;
    return { message: script.shift(), usage: { prompt_tokens: 10, completion_tokens: 5 } };
  };

  const tools = createTools(tmp);
  const r = await runAgent('修好 orders.js', { llm: fakeLlm, tools, maxSteps: 8 });

  assert.equal(r.ok, true);
  assert.equal(r.steps, 5);
  assert.equal(seenTools.length, 4);
  assert.match(r.answer, /已修复/);
  assert.equal(r.usage.prompt_tokens, 50);

  // 文件真的被改了，而且行为正确
  const mod = await import(pathToFileURL(path.join(tmp, 'orders.js')).href);
  assert.equal(mod.totalRevenue([{ status: 'paid', amount: 5 }, { status: 'pending', amount: 7 }]), 5);
  assert.equal((await fs.readFile(path.join(tmp, 'orders.js'), 'utf8')), FIXED_ORDERS);

  // 修复后的那次测试输出里有 pass 2
  const toolMsgs = r.messages.filter((m) => m.role === 'tool').map((m) => m.content);
  assert.match(toolMsgs.at(-1), /pass 2/);
});

test('工具不抛异常：越界路径和危险命令都变成"错误：…"文本', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mh-test-'));
  const tools = createTools(tmp);

  const a = await tools.run('read_file', JSON.stringify({ path: '../package.json' }));
  assert.match(a, /^错误：路径越界/);

  const b = await tools.run('run_command', JSON.stringify({ command: 'rm -rf /' }));
  assert.match(b, /^错误：命令被安全带拦截/);

  const c = await tools.run('no_such_tool', '{}');
  assert.match(c, /^错误：没有名为/);

  const d = await tools.run('read_file', '{not json');
  assert.match(d, /^错误：参数不是合法 JSON/);
});

test('停止条件失效时，步数上限兜底', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mh-test-'));
  const fakeLlm = async () => ({
    message: toolCall('c', 'list_files', {}),
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });
  const r = await runAgent('永远停不下来', { llm: fakeLlm, tools: createTools(tmp), maxSteps: 3 });
  assert.equal(r.ok, false);
  assert.equal(r.steps, 3);
  assert.match(r.answer, /达到最大步数 3/);
});
