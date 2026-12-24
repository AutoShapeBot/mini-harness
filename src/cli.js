#!/usr/bin/env node
// 命令行入口：
//   node src/cli.js chat "你好"           第 0 课：裸模型单轮对话（没有工具、没有循环）
//   node src/cli.js run  "任务描述"        第 1 课：带工具的 agent loop
//   可选：--max-steps=8
import { config } from './config.js';
import { chat, LlmError } from './llm.js';
import { runAgent } from './loop.js';

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = {};
const rest = [];
for (const a of argv.slice(1)) {
  if (a.startsWith('--')) {
    const [k, v] = a.slice(2).split('=');
    flags[k] = v ?? true;
  } else {
    rest.push(a);
  }
}

function usage(code = 0) {
  console.log(`用法：
  node src/cli.js chat "你好"                          第 0 课：裸模型单轮对话
  node src/cli.js run  "任务描述" [--max-steps=8]      第 1 课：带工具的 agent loop`);
  process.exitCode = code;
}

function short(s, n = 600) {
  s = String(s ?? '');
  return s.length > n ? `${s.slice(0, n)} …(+${s.length - n} 字符)` : s;
}

function indent(text) {
  return text.split('\n').map((l) => `       ${l}`).join('\n');
}

async function main() {
  if (cmd === 'chat') {
    const text = rest.join(' ');
    if (!text) return usage(1);
    const { message, usage: u } = await chat([{ role: 'user', content: text }]);
    console.log(message.content ?? '');
    if (u) console.log(`\n[tokens] prompt ${u.prompt_tokens} · completion ${u.completion_tokens}`);
    return;
  }

  if (cmd === 'run') {
    const task = rest.join(' ');
    if (!task) return usage(1);
    const maxSteps = Number(flags['max-steps'] ?? config.maxSteps);

    const r = await runAgent(task, {
      maxSteps,
      onEvent: (e) => {
        if (e.type === 'step_start') console.log(`\n── 第 ${e.step} 步 ──`);
        else if (e.type === 'assistant') console.log(`[模型] ${short(e.text, 800)}`);
        else if (e.type === 'tool_call') console.log(`[调用] ${e.name} ${short(e.args, 200)}`);
        else if (e.type === 'tool_result') console.log(`[观察]\n${indent(short(e.result, 500))}`);
      },
    });

    const u = r.usage;
    if (r.ok) {
      console.log(`\n✔ 完成：${r.steps} 步，tokens ${u.prompt_tokens} in / ${u.completion_tokens} out`);
      if (r.answer) console.log(`\n最终答复：\n${r.answer}`);
    } else {
      console.log(`\n✘ ${r.answer}（tokens ${u.prompt_tokens} in / ${u.completion_tokens} out）`);
      process.exitCode = 1;
    }
    return;
  }

  usage(cmd ? 1 : 0);
}

main().catch((err) => {
  if (err instanceof LlmError) console.error(`出错了：${err.message}`);
  else console.error(`出错了：${err.stack ?? err}`);
  process.exitCode = 1;
});
