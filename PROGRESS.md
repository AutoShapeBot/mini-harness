# Armature · 项目档案（PROGRESS）

> 这个文件随项目目录一起走：换了工作区，先读它 + `README.md` 就能接上全部上下文。
> 路线图（Gate 0 → M2…M7 的交付物与出口标准）：`ROADMAP.md`。
> 最后更新：2026-12-25 00:40

## 一句话

边学边搭的 harness agent（`Agent = Model + Harness` 里那一层）。当前 **v0.2 = M0 + M1 + M1.5 架构底座**：TypeScript 原生跑（零运行时依赖）+ 事件日志 + 配置驱动注册 + 架构守卫测试；**尚未用真实 DeepSeek key 实跑**（`.env` 已生成，占位 key 待填）。

## 用户愿景（2026-12-24 定调）

整体架构和设计原则**从一开始就解耦、可扩展**；长期效果对标 dsh / OpenCode 级别的产品。已确认三件事：**核心 `.ts` 原生跑**、**现在做 M1.5**、**扩展性起步第 ② 档（配置驱动注册）**。

## 已定决策（2026-12-24）

| 项 | 决定 | 理由 |
|---|---|---|
| 语言 / 运行时 | TypeScript + Node 22（本机 22.23）；`.ts` 用 Node 原生 type stripping 直接跑（无构建、运行时零依赖）；`tsc --noEmit` 做类型检查（devDeps：`typescript` 5.9.3、`@types/node` ^22）；只写可擦除语法（无 enum/namespace/参数属性） | 同一种语言覆盖核心 / Web / 桌面；内网离线也能跑 |
| 架构原则 | ① 依赖只朝内（core/tools 只依赖 contracts；runtime 是唯一组合根；cli 只 import runtime）② 事件是核心唯一出口，会话日志是唯一事实源 ③ 只在会变的地方开接缝 ④ 组合优于 if/switch ⑤ 解耦用 `test/arch.test.ts` 兜底 ⑥ 现在不做动态插件/DI 容器/流式/多用户鉴权 | 用户要求"从一开始解耦可扩展"；每层可被测试替换 |
| 扩展档位 | **② 配置驱动注册**：`mini-harness.config.json`（或 `MH_CONFIG`）决定 provider / maxSteps / tools / context stage；未知名字启动即报错；以后升 ③（运行期插件树）是加层不是重写 | 用户选定；三档解释见对话，①→② 只差一份配置 + 校验 |
| 接缝（契约） | `Llm`、`ToolDef`/`ToolHost`、`Executor`、`EventStore`、`ContextStage`、`AgentEvent`（全部类型在 `src/contracts.ts`）；默认实现：OpenAI 兼容 LLM、本机执行器、JSONL/内存事件存储、system + agents_md stage | dsh/OpenCode 的共同点：模型/工具/沙箱/存储可换、核心与表面分离 |
| 事件日志 | append-only，事件：`session.created`、`turn.started`、`step.started`、`assistant.message`、`tool.call`、`tool.result`、`turn.finished`；每条带 `seq`/`ts`/`sessionId`；落 `data/sessions/<id>.jsonl`；`Session.replay(events)` 恢复会话；订阅者：CLI 渲染 / 以后 SSE / M2 评测 / M5 审计 | dsh Trajectory、Codex threads/turns/events 的同构做法；支撑恢复/分叉/压缩/审计 |
| 模型通道 | DeepSeek 公网 API（OpenAI 兼容 `/chat/completions`）；`.env` 里 `DEEPSEEK_API_KEY`，`MH_BASE_URL` / `MH_MODEL` / `MH_MAX_STEPS` / `MH_WORKSPACE` / `MH_DATA_DIR` / `MH_CONFIG` 可覆盖 | 用户选定；以后切内网网关 / Ollama 只改 `.env` |
| 最终形态 | CLI（现在）→ M6 把 runtime 包成 HTTP+SSE daemon → Web（React+Vite）→ Electron 桌面壳 | 对齐 OpenCode / OpenHands / Goose 的"一个常驻核心 + 薄客户端"共识；Tauri 依赖系统 webkit，麒麟 / 统信 ARM 风险更高 |
| 课程路线 | M0 对话 → M1 最小循环 → **M1.5 架构底座（已完成）** → M2 评测脚手架 → M3 上下文工程 → M4 可靠性 → M5 安全 → M6 记忆 → M7 校园场景 / 接 VibeAtrium | 每加一层 harness 能力，都跑同一套 10 题对比通过率 |
| 教学方式 | 脚手架式：原理 → 给骨架 + 逐行讲解 → 留动手改一处 → 跑评测对比 | 用户所选 |

## 命名（已决定暂不改名）

- **2026-12-24 决定：暂不改名，继续用 `mini-harness`**；以后想换随时可换（需同步改：目录名、`package.json` 的 `name`、README 标题、本文件、各层记忆）。
- 备用候选存档：Armature、Harness Works、Harness in the Making 等（完整两轮调研见去日对话）。
- 状态：GitHub `https://github.com/AutoShapeBot/mini-harness`（public，`main`），v0.1 已推送（`f8fdb29`、`69fe68f`），v0.2 见下。

## 技术栈调研结论（2026-12 快照）

- 开源 harness 格局：dsh（`deepseek-ai/deepseek-harness`，299.7k★，MIT，TS，"一切皆插件" Cordis，v0.1 预览）、OpenCode（235.9k★）、Codex CLI（139.9k★，默认 OS 沙箱 + threads/turns/events/approvals 协议）、Pi（129.2k★，极简）、Gemini CLI（110.2k★，个人免费入口已迁闭源 Antigravity CLI）、OpenHands（96.3k★，Canvas + software-agent-sdk + ACP）、Cline（72.3k★）、Goose（58.2k★，AAIF 基金会，ACP）、Aider（50.6k★，停更区间）、Qwen Code（31.6k★）、Crush（29.8k★，FSL 非 OSI）、Kilo（28.4k★，重建在 OpenCode server）、mini-swe-agent（10.9k★）。
- 退场/风险：Roo Code 归档（2026-05-15）、Continue 被 Cursor 收购停售、SWE-agent 仅维护、Grok Build 不收外部贡献。
- 4 条路线：① 极简可审计（mini-swe-agent / Pi / dsh 极简）② 中立聚合多表面（OpenCode / Cline / Goose / Qwen Code）③ 厂商第一方（Codex / Gemini / Kimi / MiMo / dsh）④ 平台编排运行时（OpenHands / OpenClaw / ZeroClaw）。公共底座：AGENTS.md、MCP、SKILL.md、ACP、headless JSON。
- 7 条设计原则：循环极小；事件日志为唯一事实源；核心与表面解耦·协议先行；机制代替提示词许愿；权限·审批·沙箱三层独立；接缝处扩展；模型中立 vs 厂商特化。
- 语言分布：TypeScript（OpenCode、Gemini CLI、Qwen Code、Cline、dsh）、Rust（Codex CLI、Goose、ZeroClaw）、Go（Crush）、Python（OpenHands SDK、Aider、mini-swe-agent）。

## 成果清单（v0.2，全部已写好）

```
mini-harness/
├─ README.md              教材：架构 6 原则 / 事件日志 / 配置注册 / 第一课 / 3 个动手练习 / 安全说明
├─ PROGRESS.md            本文件（状态 / 决策 / 待办）
├─ ROADMAP.md             路线图：Gate 0 → M2…M7 的目标 / 交付 / 出口标准 / 全程纪律
├─ package.json           v0.2.0；scripts: chat / run / test / typecheck；devDeps: typescript、@types/node
├─ tsconfig.json          严格模式 + erasableSyntaxOnly + allowImportingTsExtensions + noEmit
├─ mini-harness.config.json  组合配置（provider / maxSteps / tools / context）
├─ .env.example           → 复制为 .env 并填 DEEPSEEK_API_KEY（key 待用户填）
├─ .gitignore             .env / node_modules / .workbuddy/ / data/
├─ src/contracts.ts       全部接缝的契约类型（Llm / ToolDef / ToolHost / Executor / EventStore / ContextStage / AgentEvent）
├─ src/core/
│  ├─ prompts.ts          SYSTEM_PROMPT
│  ├─ session.ts          Session：messages + 事件日志 + apply 重放 + replay 恢复 + 订阅
│  ├─ context.ts          createSystemStage / createAgentsMdStage / buildContext
│  └─ loop.ts             runTurn：step 循环 → 调 llm → tool.call/result 事件 → 正常 / maxSteps / error 三种收尾
├─ src/adapters/
│  ├─ llm-openai.ts       createOpenAiLlm + LlmError
│  ├─ executor-local.ts   本机执行器：路径围栏 inside() + 危险命令黑名单 + 子进程环境清理
│  ├─ store-jsonl.ts      每会话 <id>.jsonl（id 白名单校验，ENOENT → []）
│  └─ store-memory.ts     内存 EventStore（测试/评测）
├─ src/tools/
│  ├─ builtin.ts          catalog {list_files, read_file, write_file, run_command} + createBuiltinTools(启用名列表)
│  └─ registry.ts         createToolHost：schemas + 参数 JSON 校验 + 错误包装
├─ src/config.ts          loadConfig：.env + config 文件 + env 覆盖；校验字段
├─ src/runtime.ts         createRuntime 组合根：provider/executor/store/stage/tools 装配；sessions.create/open/transcript；subscribe；readEvents；run；chat；info
├─ src/cli.ts             chat / run（薄渲染：订阅事件打印）
├─ workspace/orders.js    故意留的 bug：if (o.status = 'paid')  赋值而非比较
├─ workspace/orders.test.js  node:test 测试（当前 1 过 1 挂）
└─ test/
   ├─ smoke.test.ts       5 条：最小循环 / 工具错误文本 / 步数兜底 / JSONL 恢复多轮 / 配置驱动注册
   └─ arch.test.ts        架构守卫：import 图 + 禁止项（core/tools 无 node:/process.env/console；cli 只依赖 runtime）
```

## 已验证 / 未验证

- **已验证**：`npm test` 6/6 通过（smoke 5 + arch 1）；`npm run typecheck` 通过（tsc 5.9.3）；`node src/cli.ts` 无参数→usage(0)、未知命令→usage(1)、`chat` 缺文本→usage(1)、`--max-steps=0`→友好报错 exit 1；Node 22.23 直接 `node x.ts` 可跑；JSONL 新 runtime 恢复会话多轮（测试内）。
- **未验证**：真实 DeepSeek 的 `chat` 与 `run`（`.env` 仍是占位 key）。
- **已知坑**：`node --test` 不要不带参数全量跑（会误跑 `workspace/orders.test.ts`），测试脚本固定为两个文件；本地执行器给子进程 env 删了 `NODE_TEST_CONTEXT`，否则嵌套 `node --test` 会被拒；Node type stripping 不校验类型，改完跑 `npm run typecheck`。
- **本机现状**：仓库级 git 身份（`AutoShapeBot` / `52325497+AutoShapeBot@users.noreply.github.com`）；HTTPS 推送凭据在 Windows 凭据管理器（GCM）；已安装 devDependencies 到 `node_modules/`（gitignore，`package-lock.json` 入库）；`.env` 仍为占位 key。

## 待办（按顺序）

- [x] 项目名沿用 `mini-harness`；GitHub 仓库已建（public）；本地 `git init -b main` + 首次推送（`f8fdb29`、`69fe68f`）
- [x] M1.5 架构底座（v0.2 / `72f1273`）：TS 原生 + 解耦模块 + 事件日志 JSONL + 配置驱动注册 + 架构守卫；6/6 测试、typecheck 通过
- [ ] 用户：打开 `.env`，把 `DEEPSEEK_API_KEY=sk-在这里填你的key` 换成真实 key（别贴到聊天窗）
- [ ] 实跑 `node src/cli.ts chat "…"` 与 `node src/cli.ts run "运行测试，找出失败原因并修复 orders.js，然后重新运行测试确认全部通过。不要修改测试文件。"`，把 trace 贴回来复盘第一课
- [ ] 做 README 里的 3 个动手改动（停不下来被步数上限兜住 / 加 `delete_file` 工具并补测试（会碰 contracts→executor→builtin→config→test）/ 改 `src/core/prompts.ts` 对比步数与 tokens）
- [x] 路线图定稿并落盘 `ROADMAP.md`（Gate 0 → M2…M7；2026-12-25 定：LICENSE 暂不加、M2 十题由助手起草用户审）
- [ ] 进入 **M2 评测脚手架**：`eval/tasks/` 10 题（助手起草、用户审后冻结）+ 自动判分 + runner + 通过率表（`npm run eval` / `eval:fake`；判分读事件日志 / `runtime.run` 返回值）
- [ ] `LICENSE` 与 `package.json` 的 `license` 字段：**暂不加**（2026-12-25 用户决定，M7 前再定；届时建议 MIT / Apache-2.0，避免 FSL 类）
- [ ] M2 之后按 `ROADMAP.md`：M3 `ContextStage` 扩展（`skills` / `compaction` / `budget`）、M4 可靠性、M5 Policy + 审批 + 容器 Executor、M6 daemon(REST+SSE) + `web/` + 记忆、M7 接校园 / VibeAtrium

## 安全边界

- v0.2 的 `run_command` **不是沙箱**：只是"工作目录 = workspace + 危险命令黑名单"，命令仍可能 `cd ..` 逃逸。学习期只在 `workspace/` 里玩。真隔离（Docker / 白名单 / 审批门 / 审计）是 M5，换 `Executor` 实现即可。
- key 只放 `.env`（已 gitignore），不入库、不发聊天。会话事件日志落 `data/`（已 gitignore）。

## 换工作区怎么办

- 把整个 `mini-harness/` 目录复制 / 移动到新工作区即可，本文件随行；新会话开场说一句："读 `mini-harness/PROGRESS.md`、`ROADMAP.md` 和 `README.md`，我们继续"。若换了机器，`npm install` 装回两个 devDependencies 即可（运行时仍零依赖）。
