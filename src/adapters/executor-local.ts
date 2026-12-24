import fs from 'node:fs/promises';
import path from 'node:path';
import { exec } from 'node:child_process';
import type { DirEntry, Executor, RunCommandResult } from '../contracts.ts';

// v0.1 的安全带只是几条黑名单，不是真沙箱（第 5 课才做真隔离）
const DANGEROUS: RegExp[] = [
  /rm\s+-[a-zA-Z]*r[a-zA-Z]*f?\s+[\/~]/i,
  /rm\s+-[a-zA-Z]*f[a-zA-Z]*r?\s+[\/~]/i,
  /\bformat\s+[a-z]:/i,
  /\bmkfs\b/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /\bdiskpart\b/i,
  /del\s+\/s\s+\/q\s+[a-z]:\\/i,
];

const COMMAND_TIMEOUT_MS = 20_000;

/** 本机执行器：workspace 围栏 + 危险命令黑名单。以后换 Docker 沙箱 = 换一个 Executor 实现 */
export function createLocalExecutor(workspaceDir: string): Executor {
  const root = path.resolve(workspaceDir);

  // 路径围栏：所有文件访问只能落在 workspace 里面
  function inside(relPath: string): string {
    const abs = path.resolve(root, relPath);
    if (abs !== root && !abs.startsWith(root + path.sep)) {
      throw new Error(`路径越界：只能访问工作区内的文件（${relPath}）`);
    }
    return abs;
  }

  return {
    async listDir(relDir = '.'): Promise<DirEntry[]> {
      const entries = await fs.readdir(inside(relDir), { withFileTypes: true });
      return entries.map((entry) => ({ name: entry.name, type: entry.isDirectory() ? 'dir' : 'file' }));
    },

    async readText(relPath: string): Promise<string> {
      if (!relPath || typeof relPath !== 'string') throw new Error('缺少 path 参数');
      return await fs.readFile(inside(relPath), 'utf8');
    },

    async writeText(relPath: string, content: string): Promise<{ bytes: number }> {
      if (!relPath || typeof relPath !== 'string') throw new Error('缺少 path 参数');
      const abs = inside(relPath);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      const text = content ?? '';
      await fs.writeFile(abs, text, 'utf8');
      return { bytes: Buffer.byteLength(text, 'utf8') };
    },

    async runCommand(command: string): Promise<RunCommandResult> {
      if (!command || typeof command !== 'string') throw new Error('缺少 command 参数');
      if (DANGEROUS.some((re) => re.test(command))) {
        throw new Error('命令被安全带拦截：看起来可能造成破坏性后果');
      }
      // 给子进程一个干净的环境：去掉测试框架留下的标记，否则子进程里再跑 node --test 会拒绝执行
      const childEnv = { ...process.env };
      delete childEnv.NODE_TEST_CONTEXT;

      return await new Promise<RunCommandResult>((resolve) => {
        exec(
          command,
          { cwd: root, env: childEnv, timeout: COMMAND_TIMEOUT_MS, maxBuffer: 1024 * 1024, windowsHide: true },
          (err, stdout, stderr) => {
            const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
            resolve({
              exitCode,
              stdout,
              stderr,
              timedOut: Boolean(err && (err as { killed?: boolean }).killed),
            });
          },
        );
      });
    },
  };
}
