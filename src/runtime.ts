import path from 'node:path';
import type {
  AgentEvent,
  ContextStage,
  EventListener,
  EventStore,
  Executor,
  Llm,
  RunResult,
  SessionStatus,
  ToolDef,
  ToolHost,
  Usage,
} from './contracts.ts';
import { loadConfig, type AppConfig } from './config.ts';
import { Session } from './core/session.ts';
import { runTurn } from './core/loop.ts';
import { createAgentsMdStage, createSystemStage } from './core/context.ts';
import { SYSTEM_PROMPT } from './core/prompts.ts';
import { createOpenAiLlm } from './adapters/llm-openai.ts';
import { createJsonlStore } from './adapters/store-jsonl.ts';
import { createLocalExecutor } from './adapters/executor-local.ts';
import { createBuiltinTools } from './tools/builtin.ts';
import { createToolHost } from './tools/registry.ts';

export { LlmError } from './adapters/llm-openai.ts';

export interface RuntimeOptions {
  configFile?: string;
  /** 直接覆盖配置字段（优先于配置文件；测试 / 评测脚本常用） */
  config?: Partial<AppConfig>;
  llm?: Llm;
  executor?: Executor;
  store?: EventStore;
  toolHost?: ToolHost;
  /** 在内置工具之后追加自定义工具 */
  extraTools?: ToolDef[];
  systemPrompt?: string;
  /** 在配置的上下文 stage 之后追加自定义 stage */
  extraStages?: ContextStage[];
}

export interface SessionInfo {
  id: string;
  title?: string;
  createdAt: string;
}

/**
 * 组合根：读配置 → 按名字从目录里装配 provider / 工具 / 上下文 stage → 返回 Runtime 公开 API。
 * 所有会变的能力都在这里接线；core / tools / adapters 互相不知道对方的存在。
 */
export function createRuntime(options: RuntimeOptions = {}) {
  const loaded = loadConfig(options.configFile);
  const cfg: AppConfig = { ...loaded, ...(options.config ?? {}) };

  const executor = options.executor ?? createLocalExecutor(cfg.workspaceDir);
  const store = options.store ?? createJsonlStore(path.join(cfg.dataDir, 'sessions'));

  const providerFactories: Record<string, () => Llm> = {
    openai: () => createOpenAiLlm({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model }),
  };
  let llm: Llm;
  if (options.llm) {
    llm = options.llm;
  } else {
    const factory = providerFactories[cfg.provider];
    if (!factory) throw new Error(`未知 provider：${cfg.provider}（可选：${Object.keys(providerFactories).join(' / ')}）`);
    llm = factory();
  }

  const systemPrompt = options.systemPrompt ?? SYSTEM_PROMPT;
  const stageFactories: Record<string, () => ContextStage> = {
    system: () => createSystemStage(systemPrompt),
    agents_md: () =>
      createAgentsMdStage(async () => {
        try {
          return await executor.readText('AGENTS.md');
        } catch {
          return null;
        }
      }),
  };
  const stages: ContextStage[] = cfg.context.map((name) => {
    const factory = stageFactories[name];
    if (!factory) throw new Error(`未知上下文 stage：${name}（可选：${Object.keys(stageFactories).join(' / ')}）`);
    return factory();
  });
  if (options.extraStages?.length) stages.push(...options.extraStages);

  const toolHost: ToolHost =
    options.toolHost ??
    createToolHost([...createBuiltinTools(cfg.tools, { executor }), ...(options.extraTools ?? [])]);

  const sessionsById = new Map<string, Session>();
  const listenersById = new Map<string, Set<EventListener>>();
  let idCounter = 0;

  function newSessionId(): string {
    idCounter += 1;
    return `s_${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  }

  function register(session: Session): void {
    sessionsById.set(session.id, session);
    session.subscribe((event) => {
      const bucket = listenersById.get(session.id);
      if (!bucket) return;
      for (const listener of bucket) listener(event);
    });
  }

  async function getSession(sessionId: string): Promise<Session> {
    const cached = sessionsById.get(sessionId);
    if (cached) return cached;
    const events = await store.read(sessionId);
    if (events.length === 0) throw new Error(`会话不存在：${sessionId}`);
    const session = Session.replay(events, store);
    register(session);
    return session;
  }

  return {
    config: cfg,

    /** 第 0 课：裸模型单轮对话（无工具、无循环、不落会话日志） */
    async chat(text: string): Promise<{ content: string; usage: Usage | null }> {
      const { message, usage } = await llm([{ role: 'user', content: text }]);
      return { content: message.content ?? '', usage: usage ?? null };
    },

    sessions: {
      async create(opts: { title?: string; owner?: string } = {}): Promise<SessionInfo> {
        const session = new Session(newSessionId(), store);
        register(session);
        await session.append({ type: 'session.created', title: opts.title, owner: opts.owner });
        return { id: session.id, title: session.title, createdAt: session.createdAt };
      },

      async open(sessionId: string): Promise<SessionInfo & { turns: number; status: SessionStatus }> {
        const session = await getSession(sessionId);
        return {
          id: session.id,
          title: session.title,
          createdAt: session.createdAt,
          turns: session.turnCount,
          status: session.status,
        };
      },

      /** 读取会话的对话记录（由事件重放得到） */
      async transcript(sessionId: string) {
        const session = await getSession(sessionId);
        return session.messages.slice();
      },
    },

    /** 订阅某个会话的实时事件（CLI 渲染 / 以后 SSE 推送 / 评测收集都用这个） */
    subscribe(sessionId: string, listener: EventListener): () => void {
      let set = listenersById.get(sessionId);
      if (!set) {
        set = new Set<EventListener>();
        listenersById.set(sessionId, set);
      }
      const bucket = set;
      bucket.add(listener);
      return () => {
        bucket.delete(listener);
      };
    },

    /** 读会话的完整事件日志（内存里有就读内存，否则读存储） */
    async readEvents(sessionId: string): Promise<AgentEvent[]> {
      const cached = sessionsById.get(sessionId);
      if (cached) return cached.events.slice();
      return await store.read(sessionId);
    },

    async run(sessionId: string, task: string, opts: { maxSteps?: number } = {}): Promise<RunResult> {
      const session = await getSession(sessionId);
      const maxSteps = opts.maxSteps ?? cfg.maxSteps;
      if (!Number.isInteger(maxSteps) || maxSteps < 1) {
        throw new Error(`maxSteps 必须是正整数（收到 ${maxSteps}）`);
      }
      return await runTurn(session, task, { llm, toolHost, context: stages, maxSteps });
    },

    /** 诊断信息：当前装入的能力（CLI / 测试 / 以后 Web 状态页用） */
    info() {
      return {
        provider: cfg.provider,
        model: cfg.model,
        maxSteps: cfg.maxSteps,
        tools: toolHost.schemas.map((schema) => schema.function.name),
        context: stages.map((stage) => stage.name),
        workspaceDir: cfg.workspaceDir,
        dataDir: cfg.dataDir,
        configFile: cfg.configFile,
      };
    },
  };
}

export type MiniRuntime = ReturnType<typeof createRuntime>;
