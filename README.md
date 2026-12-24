# mini-harness

边学边写的 harness agent。**零 npm 依赖**，只用 Node 22 内置能力（`fetch`、`node:test`、`node:child_process`），内网 / 离线机器也能跑。

当前进度：**v0.1 = 第 0 课（裸模型对话）+ 第 1 课（最小 agent loop）**（项目状态、决策记录与待办见 `PROGRESS.md`）

---

## 它现在能做什么

一条命令，让模型在 `workspace/` 里自己看文件、跑测试、改代码、再跑测试——把一个故意的 bug 修好：

```
node src/cli.js run "运行测试，找出失败原因并修复 orders.js，然后重新运行测试确认全部通过。不要修改测试文件。"
```

它跑起来大致长这样（模型是概率的，步骤和措辞每次略有不同）：

```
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
── 第 5 步 ──
[调用] run_command {"command":"node --test"}
[观察] 退出码: 0 ... pass 2 ...
── 第 6 步 ──
[模型] 已修复 orders.js 中的赋值 bug（= 改为 ===）……
✔ 完成：6 步，tokens 5xxx in / xxx out
```

## 目录

```
mini-harness/
├─ .env.example     复制成 .env，填入你的 DEEPSEEK_API_KEY
├─ src/config.js    所有可调项（key、baseUrl、模型名、工作区目录、步数上限）
├─ src/llm.js       模型通道：POST {baseUrl}/chat/completions，OpenAI 兼容协议
├─ src/tools.js     4 个工具（list_files / read_file / write_file / run_command）+ 路径围栏
├─ src/loop.js      最小 agent loop —— 整套 harness 的心脏，不到 50 行
├─ src/cli.js       命令行入口：chat / run
├─ workspace/       模型唯一能碰的目录（里面有一个待修的 bug 和它的测试）
└─ test/smoke.test.mjs   用"假模型"给 harness 做确定性测试（不联网、不花钱）
```

## 跑起来（3 步）

1. **确认 Node ≥ 22**：`node --version`（本机是 22.23，无需 `npm install`）。
2. **配置 key**：把 `.env.example` 复制为 `.env`，把 `DEEPSEEK_API_KEY` 换成你自己的 DeepSeek key。
   - key 只放在 `.env` 里（已在 `.gitignore` 中），不要贴到聊天窗口。
   - 想换别的 OpenAI 兼容服务商：改 `.env` 里 `MH_BASE_URL` 和 `MH_MODEL` 即可（base_url 写到 `/v1` 那一级，若服务商要求）。
3. **先裸模型、再带 harness**：

```bash
# 第 0 课：裸模型，单轮问答，没有工具、没有循环
node src/cli.js chat "用一句话解释什么是 agent harness"

# 第 1 课：带工具的 agent loop
node src/cli.js run "运行测试，找出失败原因并修复 orders.js，然后重新运行测试确认全部通过。不要修改测试文件。"

# 不想花 token 时，验证 harness 本身是否正常（假模型脚本，不联网）
npm test
```

## 第一课：4 个文件讲完 harness 的心脏

对照第一课那张"模型—驾驭层—环境"的图来看代码：

| 图里的模块 | 对应文件 | 它做的事 |
|---|---|---|
| 模型通道 | `src/llm.js` | 把 `messages` 发给模型，拿回一条 `assistant` 消息（里面可能有 `tool_calls`） |
| 工具接口 + 权限沙箱（雏形） | `src/tools.js` | 告诉模型有哪些工具；真正执行；路径围栏；工具出错也返回文本 |
| 任务循环与编排 | `src/loop.js` | 唯一的 `for` 循环：调模型 → 执行工具 → 回填 → 再调模型 → 停止 |
| 客户端 | `src/cli.js` | 把每一步事件打印出来，让你"看见" harness 在干什么 |

**循环的全部秘密就三点**（都在 `src/loop.js`）：

1. 每次调用都把**整个 `messages` 数组**发给模型——模型本身不记得任何东西，是 harness 每次重新递给它。
2. 模型返回 `tool_calls`，就逐个执行，把结果包成 `{ role: "tool", tool_call_id, content }` 塞回 `messages`。
3. 模型**不再要工具**（`calls.length === 0`）就结束；否则继续。步数用完还没结束，由 `maxSteps` 兜底。

还有两个值得停下来想一想的细节：

- **为什么工具出错不抛异常，而是返回 `"错误：……"`？**
  因为错误也是观察结果。模型看到"路径越界"或"退出码 1 + 报错文本"，才知道下一步怎么改。直接抛异常会让循环崩掉，人也拿不到可恢复的轨迹。
- **为什么会有 `npm test` 里的"假模型"？**
  harness 的价值是确定性，那你得能确定性地测它。假模型按脚本吐固定响应，就能在没 key、没网的情况下验证"循环 + 工具 + 围栏"本身是对的。这也是第 2 课"评测脚手架"的种子。

## 动手改 3 处（每处 5 分钟，改完跑一跑）

1. **让模型"停不下来"**：把 `src/loop.js` 里的 `if (calls.length === 0)` 临时改成 `if (false)`，用 `--max-steps=3` 跑一次 `run`。看它是怎么被步数上限兜住、以 `✘ 达到最大步数 3` 结束的。然后改回来。
   想清楚：如果没有这个上限，会发生什么？
2. **加一个工具**：在 `src/tools.js` 里加 `delete_file({ path })`——`impls` 里写实现、`schemas` 里写说明。再加一条测试到 `test/smoke.test.mjs`，确认它同样被路径围栏挡住越界路径。
   想清楚：给模型这个工具之前，你会先加什么护栏？（提示：第 5 课的审批门）
3. **改 `SYSTEM_PROMPT` 里的一句话**：比如加一句"每次修改文件前必须先 read_file 读完它"。对比改前改后的步骤数、`[调用]` 顺序和 token 用量，记下差异。
   （你会发现 harness 的一点点改动，行为就变了——这正是"同一模型、不同 harness"。）

## 安全说明（重要）

v0.1 的 `run_command` 只是"工作目录 = `workspace/` + 几条危险命令黑名单"，**不是真沙箱**：命令里仍然可以写 `cd ..` 或脚本逃出去。学习期只在 `workspace/` 里玩，不要指向真实项目或敏感目录。

真正的隔离（Docker / 白名单 / 逐条审批 / 审计日志）是第 5 课的内容；在那之前，请把它当成"用来学原理的玩具"。

## 接下来

- **M2 评测脚手架**：10 道固定题目 + 自动判分（检查文件内容 / 退出码），输出通过率表。之后每加一层 harness 能力，都跑同一套题对比通过率。
- **M3 上下文工程**：工具输出截断、历史摘要压缩、token 预算——看"模型看到什么"怎样决定成败。
- **M4 可靠性 / M5 安全 / M6 记忆**……最后 M6 把 `loop.js` 包成 HTTP 服务（`node:http` + SSE），Web UI 和桌面端都只是它的薄客户端。
