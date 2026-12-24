# mini-harness · 路线图（ROADMAP）

> 状态：2026-12-25 ｜ 当前位置：**v0.2（M1.5 架构底座）已交付** ｜ 下一站：Gate 0 → M2 评测脚手架
> 状态与决策档案见 `PROGRESS.md`；教材见 `README.md`。本文件只回答"按什么顺序做什么、做到什么算过关"。

```
Gate 0（你：填 key 实跑 + 3 个练习）
   │
M2 评测脚手架 ─▶ M3 上下文工程 ─▶ M4 可靠性 ─▶ M5 安全与隔离 ─▶ M6 常驻核心+多端+记忆 ─▶ M7 接校园/VibeAtrium
 v0.3            v0.4             v0.5           v0.6              v0.7                        v1.0 候选
```

三条不变约束：**核心零运行时依赖**；**每步有测试 + 类型检查、可回退**；**从 M2 起，每加一层 harness 都用同一套 10 题做对比**。

## 阶段总览

| 阶段 | 目标 | 主要交付 | 出口标准（DoD） |
|---|---|---|---|
| Gate 0 | 把系统真跑起来、体验第一课 | 填 `.env` 真实 key；实跑 `chat` / `run`；3 个动手练习 | 拿到真实 trace；练习完成/记录 |
| M2 · 评测脚手架 | 把"改动好不好"变成可度量 | `eval/`：10 题 fixtures + 自动判分 + runner；通过率表；假模型回归 | 一条命令产出 v0.2 基线表；10 题冻结 |
| M3 · 上下文工程 | 模型看到什么决定成败 | `skills` / `compaction` / `budget` 三个 `ContextStage` | ≥2 个新 stage 有单测；同题 tokens 降、通过率不降（或可解释） |
| M4 · 可靠性 | 多步任务不翻车 | 重试退避、循环检测、预算护栏、参数校验、未完成 turn 续跑 | 故障注入假模型测试全绿；对比表更稳 |
| M5 · 安全与隔离 | 敢在校园里给别人用 | `Policy` + 审批事件流 + CLI 确认 + 容器 `Executor`；默认写操作 ask | 越权/危险操作测试全部拦截或进审批；对比表可解释 |
| M6 · 常驻核心 + 多端 + 记忆 | 从 CLI 变成"一个常驻核心 + 薄客户端" | `node:http` daemon（REST + SSE）、`web/`（React+Vite+TS）、记忆（`node:sqlite`） | CLI 与浏览器消费同一事件流；重启可续；对比照跑 |
| M7 · 接校园 / VibeAtrium | 校内能用、能接 | CAS、多用户/配额、内网模型网关、MCP 客户端、Electron 壳、ARM64 部署包 | 部门内网 2–3 位同事真实试用 |

## 各阶段明细

### Gate 0 · 开跑前（用户）
- `.env` 填真实 `DEEPSEEK_API_KEY`（不贴聊天窗）；跑 `node src/cli.ts chat "…"`、`node src/cli.ts run "运行测试，…"`，trace 发回复盘。
- README 的 3 个动手改动：停不下来被步数上限兜住 / 加 `delete_file`（会碰 contracts → executor → builtin → config → test）/ 改 `src/core/prompts.ts` 对比步数与 tokens。
- 没有真 key 时：M2 脚手架与假模型测试照常可做，只差真实基线数字。

### M2 · 评测脚手架（v0.3）
- `eval/tasks/<id>/`：fixture 工作区 + 任务 prompt + 判分 spec（文件内容/正则、退出码、测试输出解析）。
- `eval/run.ts`：对每题：复制 fixture 到临时目录 → `createRuntime({ llm, executor, store: 内存, config: { workspaceDir: tmp, maxSteps } })` → `run` → 判分 → 记录步数 / tokens / 事件；重复 3 次统计稳定性。
- 命令：`npm run eval`（真模型）/ `npm run eval:fake`（假模型离线验证脚手架）；`test/eval.test.ts` 守脚手架自身。
- 产出：终端通过率表 + `eval/reports/<ts>.json`；**v0.2 基线**留档并写入 `PROGRESS.md`。
- 约定：10 题由助手起草（含 2–3 道校园/日常风），用户审核增删后**冻结**，否则失去跨版本可比性。
- 架构意义：第一个"非 CLI 消费者"，判分只读事件日志 / `runtime.run` 返回值，顺带验证解耦。
- 出口：一条命令出表；假模型测试全绿；基线表落档。

### M3 · 上下文工程（v0.4）
- `skills` stage：扫 `skills/*/SKILL.md`（YAML frontmatter `name`/`description`），常驻 name+description，指示模型需要时 `read_file` 读全文（渐进披露，兼容 Agent Skills 格式）。
- `compaction` stage：历史 / 工具输出超阈值时摘要或截断（阈值进配置）。
- `budget` stage：工具输出上限、历史条数、token 记账（事件里的 usage）。
- 出口：≥2 个新 stage 有单测；同 10 题对比 tokens 明显下降且通过率不降（或说明取舍）；结果记入版本对比。

### M4 · 可靠性（v0.5）
- LLM 调用重试退避（429/5xx/超时）；相同 tool+args 重复调用的循环检测；步数 / token / 墙钟预算；工具参数校验更严（返错给模型）；未完成 turn 的续跑（`Session.replay` 已有）。
- 出口：故障注入假模型测试（坏 JSON、空响应、超时、重复调用）全绿；10 题对比稳定性提升。

### M5 · 安全与隔离（v0.6）
- `Policy` 契约 + 默认策略：按工具/路径/命令 allow · ask · deny；审批请求进入事件流（`approval.requested` / `approval.resolved`）；`runtime.approve()`；CLI 交互确认；超时未批 → deny。
- 容器版 `Executor`（Docker / 只读挂载 / 断网 / 资源限制），本机执行器保留开发用；默认写操作 ask、对外部署默认容器；审计 = 事件日志。
- 出口：越权/危险操作测试集全部拦截或进审批；10 题对比可解释（允许通过率小降换安全）。
- 备注：本机 Docker 尚未首次启动（WSL 待重启），容器沙箱可先在 Linux / CI 验证。

### M6 · 常驻核心 + 多端 + 记忆（v0.7）
- daemon：`node:http` 单端口，REST 命令（建会话/发任务/审批）+ SSE 事件流（`?since=seq` 断点续传）+ 本地 token 鉴权；SSE 只是事件日志的订阅者。
- `web/`：独立 `package.json`（React + Vite + TS，不进核心依赖）；会话列表、对话流、事件时间线、审批弹窗；注意 Win7 浏览器基线（Chrome 109，收紧 Vite target）。
- 记忆：会话摘要 + 跨会话检索（`node:sqlite` FTS5，仍零依赖），做成 context stage。
- 出口：CLI 与浏览器消费同一事件流；daemon 重启后会话可续；10 题对比照跑。

### M7 · 接校园 / VibeAtrium（v1.0 候选）
- CAS 单点登录（`Session.owner` 已预埋）；多用户 / 配额；内网模型网关（env 已支持）；MCP 客户端（挂 `ToolHost` 后）；Electron 桌面壳；麒麟/统信 ARM64 Docker 部署包；VibeAtrium 门户注册与审计对接。
- 出口：部门内网 2–3 位同事真实试用。

## 贯穿全程的纪律
1. 每步收尾：`npm test` + `npm run typecheck` 绿 → 更新 `PROGRESS.md`（与必要时的 `ROADMAP.md`）→ 小步 commit + push。
2. 核心零运行时依赖不破；新增依赖先进 devDependencies 并商量。
3. 从 M2 起：每加一层 harness 都跑同一套 10 题，用数据说话。
4. 教学节奏不变：原理 → 骨架 → 逐行讲解 → 留一处动手改 → 评测对比。

## 已定 / 待定
- 已定（2026-12-25）：`.ts` 原生跑（Node 22 type stripping）；扩展档位 ② 配置驱动注册（`mini-harness.config.json`）；M2 十题由助手起草、用户审核；本路线图落盘为 `ROADMAP.md`。
- 待定：`LICENSE` —— **暂不加**（M7 前再定；建议届时选 MIT / Apache-2.0，避免 FSL 类）。
