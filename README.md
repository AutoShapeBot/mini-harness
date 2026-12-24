# mini-harness

边学边写的 harness agent。**零运行时依赖**：只用 Node 22 内置能力（原生 TypeScript type stripping、`fetch`、`node:test`、`node:child_process`），内网 / 离线机器也能跑。

当前进度：**v0.2 = 第 0 课（裸模型对话）+ 第 1 课（最小 agent loop）+ M1.5（解耦架构底座）**（项目状态、决策记录与待办见 `PROGRESS.md`；路线图见 `ROADMAP.md`）

---

## 它现在能做什么

一条命令，让模型在 `workspace/` 里自己看文件、跑测试、改代码、再跑测试——把一个故意的 bug 修好：

```bash
node src/cli.ts run "运行测试，找出失败原因并修复 orders.js，然后重新运行测试确认全部通过。不要修改测试文件。"
```

它跑起来大致长这样（模型是概率的，步骤和措辞每次略有不同）：

```
[会话] s_m2x9k1ab3f（事件日志：.../data/sessions）
── 第 1 步 ──
[调用] list_files {"dir":"."}
[观察]
       FILE orders.js
       FILE orders.test.js
── 第 2 步 ──
[调用] run_command {"command":"node --test"}
[观察]
       退出码: 1
       ... not ok 1 - 只统计已支付订单的金额 ... 2800 !== 1500
── 第 3 步 ──
[调用] read_file {"path":"orders.js"}
[观察] ... 带行号的文件内容 ...
── 第 4 步 ──
[调用] write_file {"path":"orders.js","content":"..."}
[观察] 已写入 orders.js（… 字节）
── 第 5 步 ──
[调用] run_command {"command":"node --test"}
[观察] 退出码: 0 ... pass 2 ...
── 第 6 步 ──
[模型] 已修复 orders.js 中的赋值 bug（= 改为 ===）……
✔ 完成：6 步，tokens 5xxx in / xxx out
```

每次运行还会落一份事件日志：`data/sessions/<会话 id>.jsonl`（一行一个事件）。

## 架构：从一开始就解耦、可扩展

```
src/cli.ts（薄客户端：只订阅事件、只发命令；以后 Web / 桌面同样只走 runtime）
    │
src/runtime.ts  ← 组合根 createRuntime(options)：按配置装配一切，唯一公开 API
    │
    ├── src/core/       纯逻辑，零 I/O、不碰 node:（session · loop · context · prompts）
    ├── src/adapters/   实现契约，只有这里碰 fs / fetch / 子进程（llm-openai · executor-local · store-jsonl · store-memory）
    ├── src/tools/      工具层：builtin（4 个内置工具）· registry（ToolHost）
    └── src/contracts.ts  所有接缝的契约（类型）：Llm / ToolDef / ToolHost / Executor / EventStore / ContextStage / AgentEvent
```

**6 条设计原则**（每条都有测试兜底）：

1. **依赖只朝内**：`core`、`tools` 只依赖 `contracts`；只有 `runtime.ts` 可以 import 所有区域；`cli.ts` 只能 import `runtime.ts`。核心不碰 `node:`、`process.env`、`console`。
2. **一个组合根**：`createRuntime(options)` 显式装配；测试里换假模型 = 传一个 `llm` 函数。
3. **事件是核心唯一出口，会话日志是唯一事实源**（见下）。
4. **只在会变的地方开接缝**：模型通道、执行器、事件存储、工具、上下文 stage、配置；其余保持具体实现。
5. **组合优于 if/switch**：工具、上下文 stage、provider 都是"目录 + 名字"，由配置挑选、由组合根装配。
6. **解耦用测试兜底**：`test/arch.test.ts` 扫 import 图——谁越界谁红。

### 事件日志（append-only）

一次 `run` 产生的事件流（每条带 `seq`、`ts`、`sessionId`）：

```
session.created → turn.started → step.started → assistant.message
                → tool.call → tool.result →（下一步……）→ turn.finished
```

- `src/core/session.ts` 的 `Session` 只做两件事：把事件 append 进日志；用 `apply(event)` 从事件推出状态（消息、轮次、用量、状态）。
- 存进 `data/sessions/<id>.jsonl` 后：**重启进程 → `runtime.sessions.open(id)` → 重放日志 → 会话恢复**（多轮继续跑，测试里验证过）。
- CLI 的打印、以后 Web 的 SSE 推送、M2 评测的判分、M5 的审计都只是这个事件流的订阅者（`runtime.subscribe(id, fn)`）。

### 配置驱动注册（扩展性第 ② 档）

`mini-harness.config.json` 决定装入哪些内置能力，不用改代码：

```json
{
  "provider": "openai",
  "maxSteps": 12,
  "tools": ["list_files", "read_file", "write_file", "run_command"],
  "context": ["system", "agents_md"]
}
```

- 从 `tools` 里删掉 `run_command` → 模型就看不到这个工具；写个未知名字 → 启动即报错（并列出可选值）。
- `context` 目前有两个 stage：`system`（注入 `SYSTEM_PROMPT`）、`agents_md`（若工作区根有 `AGENTS.md`，把内容注入为第二条 system 消息）。
- 优先级：内置默认值 < `mini-harness.config.json`（或 `MH_CONFIG`）< 环境变量（`.env`）。密钥只从 `DEEPSEEK_API_KEY` 读，不进配置文件。
- 再往上还有第 ③ 档（运行期插件树，如 dsh 的 Cordis）；现在刻意不做——契约与组合根已就位，到时候是加一层，不是重写。

## 目录

```
mini-harness/
├─ .env.example             复制成 .env，填入你的 DEEPSEEK_API_KEY
├─ mini-harness.config.json 组合配置：provider / maxSteps / tools / context
├─ tsconfig.json            tsc --noEmit 类型检查（只检查、不产出；Node 22 直接跑 .ts）
├─ src/
│  ├─ contracts.ts          所有接缝的契约（类型）
│  ├─ core/                 session.ts（会话+事件日志）· loop.ts（最小循环）· context.ts（stage 管线）· prompts.ts
│  ├─ adapters/             llm-openai.ts · executor-local.ts · store-jsonl.ts · store-memory.ts
│  ├─ tools/                builtin.ts（4 个工具）· registry.ts（ToolHost：schemas + 参数解析 + 错误包装）
│  ├─ config.ts             .env + mini-harness.config.json → AppConfig
│  ├─ runtime.ts            组合根 createRuntime()：sessions / run / subscribe / readEvents / chat / info
│  └─ cli.ts                命令行入口：chat / run（薄渲染客户端）
├─ workspace/               模型唯一能碰的目录（里面有一个待修的 bug 和它的测试）
├─ data/sessions/           会话事件日志（.gitignore）
└─ test/
   ├─ smoke.test.ts         假模型确定性测试：循环 / 工具错误文本 / 步数兜底 / JSONL 恢复 / 配置装配
   └─ arch.test.ts          架构守卫：import 图与禁止项
```

## 跑起来（3 步）

1. **确认 Node ≥ 22**：`node --version`（本机 22.23）。**直接运行不需要 `npm install`**；只有类型检查 / 开发验证时跑 `npm install`（装上 `typescript` 与 `@types/node` 两个 devDependencies，不进运行时）。
2. **配置 key**：把 `.env.example` 复制为 `.env`，把 `DEEPSEEK_API_KEY` 换成你自己的 DeepSeek key。
   - key 只放 `.env`（已 gitignore），不要贴到聊天窗口。
   - 想换别的 OpenAI 兼容服务商：改 `.env` 里 `MH_BASE_URL` 和 `MH_MODEL` 即可（base_url 写到 `/v1` 那一级，若服务商要求）。
3. **先裸模型、再带 harness**：

```bash
# 第 0 课：裸模型，单轮问答，没有工具、没有循环
node src/cli.ts chat "用一句话解释什么是 agent harness"

# 第 1 课：带工具的 agent loop
node src/cli.ts run "运行测试，找出失败原因并修复 orders.js，然后重新运行测试确认全部通过。不要修改测试文件。"

# 不想花 token 时：假模型确定性测试 + 架构守卫
npm test

# 类型检查（需先 npm install 装 devDependencies）
npm run typecheck
```

## 第一课：循环的秘密与周围的一切

对照第一课那张"模型—驾驭层—环境"的图来看代码：

| 图里的模块 | 对应文件 | 它做的事 |
|---|---|---|
| 模型通道 | `src/adapters/llm-openai.ts`（契约 `Llm`） | 把 `messages` 发给模型，拿回一条 `assistant` 消息（里面可能有 `tool_calls`） |
| 工具接口 + 执行隔离（雏形） | `src/tools/builtin.ts` · `src/tools/registry.ts` · `src/adapters/executor-local.ts` | 告诉模型有哪些工具；真正执行；路径围栏；工具出错也返回 `"错误：…"` 文本 |
| 任务循环与会话 | `src/core/loop.ts` · `src/core/session.ts` | 唯一的 `for` 循环：调模型 → 执行工具 → 回填 → 再调模型 → 停止；每一步都写进事件日志 |
| 客户端 | `src/cli.ts` | 订阅事件并打印出来，让你"看见" harness 在干什么 |

**循环的全部秘密就三点**（都在 `src/core/loop.ts`）：

1. 每次调用都把**整个 `messages`**（由上下文 stage 对会话记录变换而来）发给模型——模型本身不记得任何东西，是 harness 每次重新递给它。
2. 模型返回 `tool_calls`，就逐个执行，结果存成 `tool.result` 事件；会话从事件重放出 `{ role: "tool", tool_call_id, content }`，下一步自然带进上下文。
3. 模型**不再要工具**（`calls.length === 0`）就结束；否则继续。步数用完还没结束，由 `maxSteps` 兜底。

还有两个值得停下来想一想的细节：

- **为什么工具出错不抛异常，而是返回 `"错误：……"`？**
  因为错误也是观察结果。模型看到"路径越界"或"退出码 1 + 报错文本"，才知道下一步怎么改。直接抛异常会让循环崩掉，人也拿不到可恢复的轨迹。
- **为什么会有假模型测试？**
  harness 的价值是确定性，那你得能确定性地测它。假模型按脚本吐固定响应，就能在没 key、没网的情况下验证"循环 + 工具 + 围栏 + 事件日志 + 配置装配"本身是对的。这也是第 2 课"评测脚手架"的种子。

## 动手改 3 处（每处 5 分钟，改完跑一跑）

1. **让模型"停不下来"**：把 `src/core/loop.ts` 里的 `if (calls.length === 0)` 临时改成 `if (false)`，用 `--max-steps=3` 跑一次 `run`。看它是怎么被步数上限兜住、以 `✘ 达到最大步数 3` 结束的。然后改回来。
   想清楚：如果没有这个上限，会发生什么？（`test/smoke.test.ts` 里"停止条件失效时"那条测试本来就在守这条底线。）
2. **加一个工具（体验"只碰接缝"）**：加 `delete_file({ path })` 会依次碰四层——`src/contracts.ts` 的 `Executor` 加一个 `removeFile` 方法；`src/adapters/executor-local.ts` 实现它（记得走 `inside()` 围栏）；`src/tools/builtin.ts` 里写工具定义并把名字加入 `TOOL_NAMES`；`mini-harness.config.json` 的 `tools` 里启用。最后在 `test/smoke.test.ts` 补一条：越界路径同样变成 `"错误：…"` 文本。
   想清楚：给模型这个工具之前，你会先加什么护栏？（提示：第 5 课的审批门）
3. **改 `SYSTEM_PROMPT` 里的一句话**：在 `src/core/prompts.ts` 加一句"每次修改文件前必须先 read_file 读完它"。对比改前改后的步骤数、`[调用]` 顺序和 token 用量，记下差异。
   （你会发现 harness 的一点点改动，行为就变了——这正是"同一模型、不同 harness"。）

## 安全说明（重要）

v0.2 的 `run_command` 只是"工作目录 = `workspace/` + 几条危险命令黑名单"，**不是真沙箱**：命令里仍然可以写 `cd ..` 或脚本逃出去。路径围栏只在 `src/adapters/executor-local.ts` 里保护文件类工具。学习期只在 `workspace/` 里玩，不要指向真实项目或敏感目录。

真正的隔离（Docker / 白名单 / 逐条审批 / 审计日志）是第 5 课的内容，到时候换掉的正是 `Executor` 这一个实现；在那之前，请把它当成"用来学原理的玩具"。

## 接下来

> 完整路线图（Gate 0 → M2…M7，每站的交付物与出口标准）见 `ROADMAP.md`。

- **M2 评测脚手架**：10 道固定题目 + 自动判分（检查文件内容 / 退出码）+ 通过率表。判分直接读事件日志 / `runtime.run` 的返回值——它是架构的第一个"非 CLI 消费者"，顺便检验解耦是否真成立。之后每加一层 harness 能力，都跑同一套题对比通过率。
- **M3 上下文工程**：在 `ContextStage` 上加 stage——工具输出截断、历史摘要压缩、token 预算——看"模型看到什么"怎样决定成败。
- **M4 可靠性 / M5 安全 / M6 记忆**……M6 把 `runtime` 包成 HTTP+SSE daemon（`node:http` + SSE 只是事件日志的另一个订阅者），Web UI 和桌面端都只是薄客户端。
