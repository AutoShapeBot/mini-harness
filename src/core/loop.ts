import type { ContextStage, Llm, LlmResponse, RunResult, ToolHost, UsageTotals } from '../contracts.ts';
import { buildContext } from './context.ts';
import type { Session } from './session.ts';

export interface LoopDeps {
  llm: Llm;
  toolHost: ToolHost;
  context: ContextStage[];
  maxSteps: number;
}

/** 最小的 agent loop：调模型 → 执行 tool_calls → 回填 → 再调模型 → 停止 */
export async function runTurn(session: Session, task: string, deps: LoopDeps): Promise<RunResult> {
  const turn = session.turnCount + 1;
  await session.append({ type: 'turn.started', turn, task });

  const usage: UsageTotals = { prompt_tokens: 0, completion_tokens: 0 };
  let steps = 0;

  for (let step = 1; step <= deps.maxSteps; step++) {
    steps = step;
    await session.append({ type: 'step.started', turn, step });

    const messages = await buildContext(deps.context, session.messages, { sessionId: session.id, turn, step });

    let response: LlmResponse;
    try {
      response = await deps.llm(messages, { tools: deps.toolHost.schemas });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const answer = `模型调用失败：${reason}`;
      await session.append({ type: 'turn.finished', turn, status: 'error', steps: step, answer, usage, error: reason });
      return { ok: false, status: 'error', answer, steps: step, usage };
    }

    const { message, usage: stepUsage } = response;
    if (stepUsage) {
      usage.prompt_tokens += stepUsage.prompt_tokens ?? 0;
      usage.completion_tokens += stepUsage.completion_tokens ?? 0;
    }
    await session.append({ type: 'assistant.message', turn, step, message });

    const calls = message.tool_calls ?? [];

    // 模型不再要工具 = 它认为任务结束（整个循环唯一的正常出口）
    if (calls.length === 0) {
      const answer = message.content ?? '';
      await session.append({ type: 'turn.finished', turn, status: 'ok', steps: step, answer, usage });
      return { ok: true, status: 'ok', answer, steps: step, usage };
    }

    // 逐个执行模型点名的工具；结果以 role:"tool" 消息回到会话（由 tool.result 事件重放得到）
    for (const call of calls) {
      const name = call.function.name;
      const args = call.function.arguments;
      await session.append({ type: 'tool.call', turn, step, callId: call.id, name, args });
      const result = await deps.toolHost.run(name, args);
      await session.append({ type: 'tool.result', turn, step, callId: call.id, name, result });
    }
  }

  // 步数用完还在打转：兜底出口，防止死循环烧钱
  const answer = `达到最大步数 ${deps.maxSteps} 仍未完成`;
  await session.append({ type: 'turn.finished', turn, status: 'max_steps', steps, answer, usage });
  return { ok: false, status: 'max_steps', answer, steps, usage };
}
