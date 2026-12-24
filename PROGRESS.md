# Armature · 项目档案（PROGRESS）

> 这个文件随项目目录一起走：换了工作区，先读它 + `README.md` 就能接上全部上下文。
> 最后更新：2026-12-24 22:56

## 一句话

边学边搭的 harness agent（`Agent = Model + Harness` 里那一层）。当前处于课程 **v0.1 = M0 + M1**：零依赖 TypeScript 核心 + 命令行入口，已用假模型验证 3/3 通过；**尚未用真实 DeepSeek key 实跑**（`.env` 已从模板生成，占位 key 待填）。

## 已定决策（2026-12-24）

| 项 | 决定 | 理由 |
|---|---|---|
| 语言 / 运行时 | TypeScript + Node 22（本机 22.23）；核心零 npm 依赖（内置 `fetch` / `node:test` / `node:child_process`） | 同一种语言覆盖核心 / Web / 桌面；VibeAtrium 前端就是 React 18 + Vite + TS；内网离线也能装能跑 |
| 模型通道 | DeepSeek 公网 API（OpenAI 兼容 `/chat/completions`）；`.env` 里 `DEEPSEEK_API_KEY`，`MH_BASE_URL` / `MH_MODEL` 可切换别家或校园内网网关 | 用户选定；以后切内网网关 / Ollama 只改 `.env` |
| 最终形态 | CLI（现在）→ M6 把 core 包成 HTTP+SSE daemon → Web（React+Vite）→ Electron 桌面壳 | 对齐 OpenCode / OpenHands / Goose 的"一个常驻核心 + 三个薄客户端"共识；Tauri 依赖系统 webkit，在麒麟 / 统信 ARM 上风险更高 |
| 课程路线 | M0 对话 → M1 最小循环 → M2 评测脚手架 → M3 上下文工程 → M4 可靠性 → M5 安全 → M6 记忆 → M7 校园场景 / 接 VibeAtrium | 每加一层 harness 能力，都跑同一套 10 题对比通过率 |
| 教学方式 | 脚手架式：原理 → 给骨架 + 逐行讲解 → 留动手改一处 → 跑评测对比 | 用户所选 |

## 命名（已决定暂不改名）

- **2026-12-24 决定：暂不改名，继续用 `mini-harness`**。用户认为名字不是当前重点；以后想换随时可换（需同步改：目录名、`package.json` 的 `name`、README 标题、本文件、各层记忆）。
- 日后备用候选（两轮调研存档）：
  - 路线一"绕开 harness、走结构/意象词"：**Armature**（雕塑/建筑骨架；GitHub 无 AI agent 占用；标语 *The frame that turns a model into an agent.*）、Halyard、Gantry、harness-from-scratch。马具/支架系英文名 2026 已被 agent 工具占满（bridle 444★、Stirrup 770★、reins 392★、paddock 179★、yoke 783★、easel 5.6k★、plinth 472★、binnacle 87★、HarnessKit 530★ 等）。
  - 路线二"不绕开 harness、表达愿景（逐步学习搭建 → 实用的 harness 系统）"：**Harness Works**（工坊 + it works；标语 *A practical agent harness, in the making.*；GitHub/npm 无同名）、Harness in the Making、Harness in Layers、Handbuilt Harness、Harness From Scratch（已有 50+ 同名/近名仓库）。
- 状态：GitHub 仓库已创建并推送 v0.1 —— `https://github.com/AutoShapeBot/mini-harness`（public，`main`，最新提交 `f8fdb29`）；目前无重命名计划。

## 技术栈调研结论（2026-12 快照）

- **TypeScript**：OpenCode、Gemini CLI、Qwen Code、Cline、Cherry Studio 等（CLI + 桌面 + Web 产品最多）
- **Python**：OpenHands、Aider、SWE-agent、LangGraph 等（框架 / 研究 / 评测）
- **Rust**：Codex CLI、Goose、OpenCode 桌面端 v2.6+、ZeroClaw（性能 / 原生桌面）
- **Go**：Crush、Multica（单二进制；桌面 / Web 生态要自己补）
- 共识架构：一个常驻核心（本地 server / daemon，管循环 / 工具 / 会话 / 上下文）+ 薄客户端（CLI/TUI、Web、桌面）

## 成果清单（v0.1，全部已写好）

```
mini-harness/
├─ README.md              教材：第一课讲解、跑法、3 个动手练习、安全说明
├─ PROGRESS.md            本文件：状态 / 决策 / 待办 / 迁移说明
├─ package.json           scripts: chat / run / test
├─ .env.example           → 复制为 .env 并填 DEEPSEEK_API_KEY（未做）
├─ .gitignore             .env / node_modules / .workbuddy/
├─ src/config.js          配置（读 .env：DEEPSEEK_API_KEY、MH_BASE_URL、MH_MODEL、MH_MAX_STEPS）
├─ src/llm.js             模型通道：fetch POST {baseUrl}/chat/completions
├─ src/tools.js           4 个工具（list_files / read_file / write_file / run_command）+ 路径围栏 + 危险命令黑名单；出错返回"错误：…"文本
├─ src/loop.js            最小 agent loop（<50 行）：调模型 → 执行 tool_calls → 回填 role:"tool" → 停止条件 / maxSteps 兜底
├─ src/cli.js             入口：chat（单轮）/ run（带工具循环，--max-steps=）
├─ workspace/orders.js    故意留的 bug：if (o.status = 'paid')  赋值而非比较
├─ workspace/orders.test.js  node:test 测试（当前 1 过 1 挂）
└─ test/smoke.test.mjs    假模型确定性测试
```

## 已验证 / 未验证

- **已验证**：`npm test` 3/3 通过；`node --test orders.test.js` 1 pass 1 fail；无 key 时 CLI 给友好报错；无参数时打印 usage；`git init -b main` + 首次提交 `f8fdb29` 已推送（`main` ↔ `origin/main` 同步、工作区干净、`.env` 未入库）。
- **未验证**：真实 DeepSeek 的 `chat` 与 `run`（等 `.env`）。
- **已知坑**：`node --test` 会误跑 `workspace/orders.test.js`，所以测试脚本固定为 `node --test test/smoke.test.mjs`；`tools.js` 给子进程 env 删掉了 `NODE_TEST_CONTEXT`，否则嵌套 `node --test` 会被拒绝执行。
- **本机现状**：`mini-harness/` 已有 `.git`（`main` 跟踪 `origin/main`，remote `https://github.com/AutoShapeBot/mini-harness.git`）；git 身份**只在仓库级**配置（`AutoShapeBot` / `52325497+AutoShapeBot@users.noreply.github.com`，全局未设）；HTTPS 推送凭据已在 Windows 凭据管理器（GCM），推送无需再登录；`.env` 已生成但仍是占位 key。

## 待办（按顺序）

- [x] 项目名沿用 `mini-harness`；GitHub 仓库 `AutoShapeBot/mini-harness` 已由用户建好（public，带 14 字节的 Initial commit）
- [x] 本地 `git init -b main`、仓库级 git 身份、首次提交 `f8fdb29` 并推送到 `origin/main`（接在远端 Initial commit 之上，未 force push）；`.gitignore` 补了 `.workbuddy/`（防工作区记忆入库）
- [ ] 用户：打开 `.env`，把 `DEEPSEEK_API_KEY=sk-在这里填你的key` 换成真实 key（别贴到聊天窗）
- [ ] 实跑 `node src/cli.js chat "…"` 与 `node src/cli.js run "运行测试，找出失败原因并修复 orders.js，然后重新运行测试确认全部通过。不要修改测试文件。"`，把 trace 贴回来复盘第一课
- [ ] 做 README 里的 3 个动手改动（停不下来被步数上限兜住 / 加 `delete_file` 工具并补测试 / 改 SYSTEM_PROMPT 对比步数与 tokens）
- [ ] 进入 **M2 评测脚手架**：10 道固定题 + 自动判分 + 通过率表

## 安全边界

- v0.1 的 `run_command` **不是沙箱**：只是"工作目录 = workspace + 危险命令黑名单"，命令仍可能 `cd ..` 逃逸。学习期只在 `workspace/` 里玩。真隔离（Docker / 白名单 / 审批门 / 审计）是 M5。
- key 只放 `.env`（已 gitignore），不入库、不发聊天。

## 换工作区怎么办

- 把整个 `mini-harness/` 目录复制 / 移动到新工作区即可，本文件随行；新会话开场说一句："读 `mini-harness/PROGRESS.md` 和 `README.md`，我们继续做 M2"。
- 旧工作区（`WorkBuddy/2026-12-24-21-13-18`）的 `.workbuddy/memory/` 不必带；关键事实已写入用户级长期记忆（跨工作区生效）。
