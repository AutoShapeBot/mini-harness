// 所有"可变接缝"的契约（端口形状）。core / tools / adapters 只认识这里的类型，
// 彼此不互相 import；runtime.ts 是唯一把它们装在一起的地方。

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

export interface UsageTotals {
  prompt_tokens: number;
  completion_tokens: number;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type Role = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatMessage {
  role: Role;
  content?: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  [key: string]: unknown;
}

export interface ToolSchema {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LlmOptions {
  tools?: ToolSchema[];
  signal?: AbortSignal;
}

export interface LlmResponse {
  message: ChatMessage;
  usage?: Usage | null;
}

/** LLM 通道：把完整 messages 发给模型，拿回一条 assistant 消息 */
export type Llm = (messages: ChatMessage[], options?: LlmOptions) => Promise<LlmResponse>;

/** 单个工具：定义 + 实现（I/O 一律经过执行器） */
export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute(args: Record<string, any>): Promise<string> | string;
}

/** 工具宿主：给模型看的 schemas + 执行入口；出错返回 "错误：…" 文本，不抛异常 */
export interface ToolHost {
  schemas: ToolSchema[];
  run(name: string, argsJson: string): Promise<string>;
}

export interface DirEntry {
  name: string;
  type: 'dir' | 'file';
}

export interface RunCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
}

/** 执行器：所有文件 / 命令 I/O 的唯一出口。换沙箱 = 换一个实现 */
export interface Executor {
  listDir(relDir: string): Promise<DirEntry[]>;
  readText(relPath: string): Promise<string>;
  writeText(relPath: string, content: string): Promise<{ bytes: number }>;
  runCommand(command: string): Promise<RunCommandResult>;
}

export type TurnStatus = 'ok' | 'max_steps' | 'error';
export type SessionStatus = 'idle' | 'running' | TurnStatus;

interface EventBase {
  seq: number;
  ts: string;
  sessionId: string;
}

/** 会话日志里的事件（append-only，seq 单调递增） */
export type AgentEvent =
  | (EventBase & { type: 'session.created'; title?: string; owner?: string })
  | (EventBase & { type: 'turn.started'; turn: number; task: string })
  | (EventBase & { type: 'step.started'; turn: number; step: number })
  | (EventBase & { type: 'assistant.message'; turn: number; step: number; message: ChatMessage })
  | (EventBase & { type: 'tool.call'; turn: number; step: number; callId: string; name: string; args: string })
  | (EventBase & { type: 'tool.result'; turn: number; step: number; callId: string; name: string; result: string })
  | (EventBase & { type: 'turn.finished'; turn: number; status: TurnStatus; steps: number; answer: string; usage: UsageTotals; error?: string });

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** append 时由 Session 补上 seq / ts / sessionId */
export type PendingEvent = DistributiveOmit<AgentEvent, 'seq' | 'ts' | 'sessionId'>;

export interface EventStore {
  append(event: AgentEvent): Promise<void>;
  read(sessionId: string): Promise<AgentEvent[]>;
}

export type EventListener = (event: AgentEvent) => void;

export interface ContextInfo {
  sessionId: string;
  turn: number;
  step: number;
}

/** 上下文管线的一环：对 messages 数组做一次变换（加系统提示、注入 AGENTS.md、压缩……） */
export interface ContextStage {
  name: string;
  apply(messages: ChatMessage[], info: ContextInfo): ChatMessage[] | Promise<ChatMessage[]>;
}

export interface RunResult {
  ok: boolean;
  status: TurnStatus;
  answer: string;
  steps: number;
  usage: UsageTotals;
}
