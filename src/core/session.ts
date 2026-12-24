import type {
  AgentEvent,
  ChatMessage,
  EventListener,
  EventStore,
  PendingEvent,
  RunResult,
  SessionStatus,
  UsageTotals,
} from '../contracts.ts';

/**
 * 会话 = 状态 + 只增事件日志。
 * - 状态全部由事件推出来（apply），所以从 JSONL 读回事件就能恢复会话
 * - 没有 I/O：只在 append 时调用注入的 store
 */
export class Session {
  id: string;
  title?: string;
  owner?: string;
  createdAt = '';
  messages: ChatMessage[] = [];
  events: AgentEvent[] = [];
  lastSeq = 0;
  turnCount = 0;
  totalUsage: UsageTotals = { prompt_tokens: 0, completion_tokens: 0 };
  status: SessionStatus = 'idle';
  lastAnswer = '';
  lastRun?: RunResult & { turn: number };

  store: EventStore;
  now: () => string;
  listeners = new Set<EventListener>();

  constructor(id: string, store: EventStore, now: () => string = () => new Date().toISOString()) {
    this.id = id;
    this.store = store;
    this.now = now;
  }

  /** 从事件日志恢复会话（空日志直接报错） */
  static replay(events: AgentEvent[], store: EventStore, now?: () => string): Session {
    if (events.length === 0) throw new Error('无法从空日志恢复会话');
    const session = new Session(events[0].sessionId, store, now);
    for (const event of events) {
      session.lastSeq = Math.max(session.lastSeq, event.seq);
      session.apply(event);
      session.events.push(event);
    }
    return session;
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async append(input: PendingEvent): Promise<AgentEvent> {
    const event = {
      ...input,
      seq: this.lastSeq + 1,
      ts: this.now(),
      sessionId: this.id,
    } as AgentEvent;
    this.lastSeq = event.seq;
    this.apply(event);
    this.events.push(event);
    for (const listener of this.listeners) listener(event);
    await this.store.append(event);
    return event;
  }

  private apply(event: AgentEvent): void {
    switch (event.type) {
      case 'session.created':
        this.title = event.title;
        this.owner = event.owner;
        this.createdAt = event.ts;
        break;
      case 'turn.started':
        this.turnCount = Math.max(this.turnCount, event.turn);
        this.status = 'running';
        this.messages.push({ role: 'user', content: event.task });
        break;
      case 'step.started':
        break;
      case 'assistant.message':
        this.messages.push(event.message);
        break;
      case 'tool.call':
        break;
      case 'tool.result':
        this.messages.push({ role: 'tool', tool_call_id: event.callId, content: event.result });
        break;
      case 'turn.finished':
        this.status = event.status;
        this.lastAnswer = event.answer;
        this.totalUsage.prompt_tokens += event.usage.prompt_tokens;
        this.totalUsage.completion_tokens += event.usage.completion_tokens;
        this.lastRun = {
          turn: event.turn,
          ok: event.status === 'ok',
          status: event.status,
          answer: event.answer,
          steps: event.steps,
          usage: event.usage,
        };
        break;
    }
  }
}
