#!/usr/bin/env node
// 命令行客户端（薄渲染层）：只通过 runtime 的公开 API 工作，不直接碰 adapter / core
//   node src/cli.ts chat "你好"          第 0 课：裸模型单轮对话（没有工具、没有循环）
//   node src/cli.ts run  "任务描述"       第 1 课：带工具的 agent loop
//   可选：--max-steps=8
import { createRuntime, LlmError } from './runtime.ts';

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags: Record<string, string | boolean> = {};
const rest: string[] = [];
for (const arg of argv.slice(1)) {
  if (arg.startsWith('--')) {
    const [k, v] = arg.slice(2).split('=');
    flags[k] = v ?? true;
  } else {
    rest.push(arg);
  }
}

function usage(code = 0): void {
  console.log(`用法：
  node src/cli.ts chat "你好"                          第 0 课：裸模型单轮对话
  node src/cli.ts run  "任务描述" [--max-steps=8]      第 1 课：带工具的 agent loop`);
  process.exitCode = code;
}

function short(text: unknown, n = 600): string {
  const s = String(text ?? '');
  return s.length > n ? `${s.slice(0, n)} …(+${s.length - n} 字符)` : s;
}

function indent(text: string): string {
  return text
    .split('\n')
    .map((line) => `       ${line}`)
    .join('\n');
}

async function main(): Promise<void> {
  if (cmd === 'chat') {
    const text = rest.join(' ');
    if (!text) return usage(1);
    const rt = createRuntime();
    const { content, usage: u } = await rt.chat(text);
    console.log(content);
    if (u) console.log(`\n[tokens] prompt ${u.prompt_tokens} · completion ${u.completion_tokens}`);
    return;
  }

  if (cmd === 'run') {
    const task = rest.join(' ');
    if (!task) return usage(1);

    const rt = createRuntime();
    const session = await rt.sessions.create({ title: short(task, 60) });
    console.log(`[会话] ${session.id}（事件日志：${rt.config.dataDir}/sessions）`);

    const unsubscribe = rt.subscribe(session.id, (event) => {
      if (event.type === 'step.started') console.log(`\n── 第 ${event.step} 步 ──`);
      else if (event.type === 'assistant.message') {
        if (event.message.content) console.log(`[模型] ${short(event.message.content, 800)}`);
      } else if (event.type === 'tool.call') console.log(`[调用] ${event.name} ${short(event.args, 200)}`);
      else if (event.type === 'tool.result') console.log(`[观察]\n${indent(short(event.result, 500))}`);
    });

    try {
      const rawMax = flags['max-steps'];
      const maxSteps = typeof rawMax === 'string' ? Number(rawMax) : rawMax === true ? Number.NaN : undefined;
      const result = await rt.run(session.id, task, maxSteps === undefined ? {} : { maxSteps });
      const u = result.usage;
      if (result.ok) {
        console.log(`\n✔ 完成：${result.steps} 步，tokens ${u.prompt_tokens} in / ${u.completion_tokens} out`);
        if (result.answer) console.log(`\n最终答复：\n${result.answer}`);
      } else {
        console.log(`\n✘ ${result.answer}（tokens ${u.prompt_tokens} in / ${u.completion_tokens} out）`);
        process.exitCode = 1;
      }
    } finally {
      unsubscribe();
    }
    return;
  }

  usage(cmd ? 1 : 0);
}

main().catch((err: unknown) => {
  if (err instanceof LlmError) console.error(`出错了：${err.message}`);
  else if (process.env.MH_DEBUG && err instanceof Error) console.error(err.stack);
  else console.error(`出错了：${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
