// 最小 agent loop —— 整套 harness 的心脏，不到 50 行。
// 循环做的事只有：把 messages 给模型 → 如果模型要调工具就执行并回填 → 再给模型 → … → 停止
import { chat } from './llm.js';
import { config } from './config.js';
import { createTools } from './tools.js';

export const SYSTEM_PROMPT = `你是一个在受限工作区里工作的编程助手。所有路径都相对于工作区根目录。

规则：
1. 先用工具查看，再动手修改；不要凭空猜测文件内容。
2. 修改后用工具运行测试或命令来验证结果。
3. 全部完成且验证通过后，用简洁的中文总结你做了什么，不要再调用工具。`;

export async function runAgent(task, options = {}) {
  const {
    maxSteps = config.maxSteps,
    llm = chat,
    tools = createTools(config.workspaceDir),
    onEvent = () => {},
  } = options;

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: task },
  ];
  const usage = { prompt_tokens: 0, completion_tokens: 0 };

  for (let step = 1; step <= maxSteps; step++) {
    onEvent({ type: 'step_start', step });

    // ① 把完整的对话历史交给模型
    const { message, usage: u } = await llm(messages, { tools: tools.schemas });
    if (u) {
      usage.prompt_tokens += u.prompt_tokens ?? 0;
      usage.completion_tokens += u.completion_tokens ?? 0;
    }
    messages.push(message);

    const calls = message.tool_calls ?? [];
    if (message.content) onEvent({ type: 'assistant', step, text: message.content });

    // ② 模型不再要工具 = 它认为任务结束（整个循环唯一的正常出口）
    if (calls.length === 0) {
      return { ok: true, answer: message.content ?? '', steps: step, usage, messages };
    }

    // ③ 逐个执行模型点名的工具，把结果作为 role:"tool" 消息塞回上下文
    for (const call of calls) {
      const name = call.function.name;
      onEvent({ type: 'tool_call', step, name, args: call.function.arguments });
      const result = await tools.run(name, call.function.arguments);
      onEvent({ type: 'tool_result', step, name, result });
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }

  // ④ 步数用完了还在打转：兜底出口，防止死循环烧钱
  return { ok: false, answer: `达到最大步数 ${maxSteps} 仍未完成`, steps: maxSteps, usage, messages };
}
