import type { ChatMessage, ContextInfo, ContextStage } from '../contracts.ts';

/** 把系统提示放到最前面 */
export function createSystemStage(systemPrompt: string): ContextStage {
  return {
    name: 'system',
    apply(messages) {
      return [{ role: 'system', content: systemPrompt }, ...messages];
    },
  };
}

/** 把工作区根目录 AGENTS.md 的内容注入为紧跟在 system 之后的第二条 system 消息（文件不存在则原样返回） */
export function createAgentsMdStage(readInstructions: () => Promise<string | null>): ContextStage {
  return {
    name: 'agents_md',
    async apply(messages) {
      const text = await readInstructions();
      if (!text || !text.trim()) return messages;
      const note: ChatMessage = { role: 'system', content: `项目说明（来自 AGENTS.md）：\n${text}` };
      const first = messages[0];
      if (first && first.role === 'system') return [first, note, ...messages.slice(1)];
      return [note, ...messages];
    },
  };
}

/** 按 stage 顺序变换 messages（先复制一层，避免 stage 改到会话里的原始记录） */
export async function buildContext(
  stages: ContextStage[],
  transcript: ChatMessage[],
  info: ContextInfo,
): Promise<ChatMessage[]> {
  let messages = transcript.slice();
  for (const stage of stages) messages = await stage.apply(messages, info);
  return messages;
}
