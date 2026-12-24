// 工具：模型能"动手"的全部方式都在这里。
// 两个职责：
//   1) schemas —— 告诉模型有哪些工具、参数长什么样（OpenAI function calling 格式）
//   2) run()   —— 真正执行，并且永远返回一段文本（出错也返回"错误：…"），不抛异常
import fs from 'node:fs/promises';
import path from 'node:path';
import { exec } from 'node:child_process';

const MAX_OUTPUT = 8000;

// v0.1 的安全带只是几条黑名单，不是沙箱（第 5 课才做真隔离）
const DANGEROUS = [
  /rm\s+-[a-zA-Z]*r[a-zA-Z]*f?\s+[\/~]/i,
  /rm\s+-[a-zA-Z]*f[a-zA-Z]*r?\s+[\/~]/i,
  /\bformat\s+[a-z]:/i,
  /\bmkfs\b/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /\bdiskpart\b/i,
  /del\s+\/s\s+\/q\s+[a-z]:\\/i,
];

export function createTools(workspaceDir) {
  const root = path.resolve(workspaceDir);

  // 路径围栏：所有文件工具只能落在 workspace 里面
  function inside(relPath) {
    const abs = path.resolve(root, relPath ?? '.');
    if (abs !== root && !abs.startsWith(root + path.sep)) {
      throw new Error(`路径越界：只能访问工作区内的文件（${relPath}）`);
    }
    return abs;
  }

  const impls = {
    async list_files({ dir = '.' } = {}) {
      const abs = inside(dir);
      const entries = await fs.readdir(abs, { withFileTypes: true });
      const lines = entries
        .filter((e) => !['node_modules', '.git'].includes(e.name))
        .slice(0, 200)
        .map((e) => `${e.isDirectory() ? 'DIR ' : 'FILE'} ${e.name}`);
      return lines.join('\n') || '(空目录)';
    },

    async read_file({ path: p, start = 1, end } = {}) {
      const abs = inside(p);
      const all = (await fs.readFile(abs, 'utf8')).split(/\r?\n/);
      const s = Math.max(1, Number(start) || 1);
      const e = Math.min(all.length, Number(end) || s + 399);
      const lines = all.slice(s - 1, e).map((l, i) => `${String(s + i).padStart(4, ' ')}| ${l}`);
      let out = lines.join('\n');
      if (e < all.length) {
        out += `\n...(共 ${all.length} 行，已显示 ${s}-${e}，可用 start/end 继续读)`;
      }
      return out;
    },

    async write_file({ path: p, content } = {}) {
      const abs = inside(p);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content ?? '', 'utf8');
      return `已写入 ${p}（${Buffer.byteLength(content ?? '', 'utf8')} 字节）`;
    },

    async run_command({ command } = {}) {
      if (!command || typeof command !== 'string') throw new Error('缺少 command 参数');
      if (DANGEROUS.some((re) => re.test(command))) {
        throw new Error('命令被安全带拦截：看起来可能造成破坏性后果');
      }
      // 给子进程一个干净的环境：去掉测试框架留下的标记，否则子进程里再跑 node --test 会拒绝执行
      const childEnv = { ...process.env };
      delete childEnv.NODE_TEST_CONTEXT;

      return await new Promise((resolve) => {
        exec(
          command,
          { cwd: root, env: childEnv, timeout: 20_000, maxBuffer: 1024 * 1024, windowsHide: true },
          (err, stdout, stderr) => {
            const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
            let out = `退出码: ${code}\n`;
            if (stdout) out += `stdout:\n${stdout}`;
            if (stderr) out += `\nstderr:\n${stderr}`;
            if (err?.killed) out += '\n(超时 20 秒，进程已被终止)';
            resolve(
              out.length > MAX_OUTPUT
                ? `${out.slice(0, MAX_OUTPUT)}\n...(输出过长已截断，原长 ${out.length} 字符)`
                : out,
            );
          },
        );
      });
    },
  };

  const schemas = [
    {
      type: 'function',
      function: {
        name: 'list_files',
        description: '列出工作区内某个目录下的文件和子目录（不递归）',
        parameters: {
          type: 'object',
          properties: { dir: { type: 'string', description: '相对工作区的目录，默认 "."' } },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'read_file',
        description: '读取工作区内某个文本文件，返回带行号的内容',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '相对工作区的文件路径' },
            start: { type: 'integer', description: '起始行（从 1 开始），默认 1' },
            end: { type: 'integer', description: '结束行（含），默认 start+399' },
          },
          required: ['path'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'write_file',
        description: '把完整内容写入工作区内的某个文件（会覆盖原文件，目录不存在会自动创建）',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '相对工作区的文件路径' },
            content: { type: 'string', description: '要写入的完整文件内容' },
          },
          required: ['path', 'content'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'run_command',
        description: '在工作区目录下执行一条 shell 命令（20 秒超时），适合跑测试、运行脚本、查看版本',
        parameters: {
          type: 'object',
          properties: { command: { type: 'string', description: '要执行的命令' } },
          required: ['command'],
        },
      },
    },
  ];

  async function run(name, argsJson) {
    const impl = impls[name];
    if (!impl) return `错误：没有名为 ${name} 的工具`;

    let args;
    try {
      args = argsJson ? JSON.parse(argsJson) : {};
    } catch {
      return `错误：参数不是合法 JSON：${String(argsJson).slice(0, 200)}`;
    }

    try {
      return await impl(args);
    } catch (err) {
      // 关键：工具失败也变成"观察结果"还给模型，让它自己决定下一步
      return `错误：${err.message}`;
    }
  }

  return { schemas, run };
}
