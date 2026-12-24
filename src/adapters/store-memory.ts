import type { AgentEvent, EventStore } from '../contracts.ts';

/** 内存事件存储：测试与评测用，不落盘 */
export function createMemoryStore(): EventStore {
  const bySession = new Map<string, AgentEvent[]>();
  return {
    async append(event) {
      const list = bySession.get(event.sessionId) ?? [];
      list.push(event);
      bySession.set(event.sessionId, list);
    },
    async read(sessionId) {
      return (bySession.get(sessionId) ?? []).slice();
    },
  };
}
