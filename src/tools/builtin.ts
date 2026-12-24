import type { Executor, ToolDef } from '../contracts.ts';

export const TOOL_NAMES = ['list_files', 'read_file', 'write_file', 'run_command'] as const;

export interface ToolDeps {
  executor: Executor;
}

const MAX_OUTPUT = 8000;

const catalog: Record<string, (deps: ToolDeps) => ToolDef> = {
  list_files: ({ executor }) => ({
    name: 'list_files',
    description: '列出工作区内某个目录下的文件和子目录（不递归）',
    parameters: {
      type: 'object',
      properties: { dir: { type: 'string', description: '相对工作区的目录，默认 "."' } },
    },
    async execute({ dir = '.' } = {}) {
      const entries = await executor.listDir(String(dir));
      const lines = entries
        .filter((entry) => !['node_modules', '.git'].includes(entry.name))
        .slice(0, 200)
        .map((entry) => `${entry.type === 'dir' ? 'DIR ' : 'FILE'} ${entry.name}`);
      return lines.join('\n') || '(空目录)';
    },
  }),

  read_file: ({ executor }) => ({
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
    async execute({ path: p, start = 1, end }: Record<string, any>) {
      if (!p || typeof p !== 'string') throw new Error('缺少 path 参数');
      const all = (await executor.readText(p)).split(/\r?\n/);
      const s = Math.max(1, Number(start) || 1);
      const e = Math.min(all.length, Number(end) || s + 399);
      const lines = all.slice(s - 1, e).map((line, index) => `${String(s + index).padStart(4, ' ')}| ${line}`);
      let out = lines.join('\n');
      if (e < all.length) {
        out += `\n...(共 ${all.length} 行，已显示 ${s}-${e}，可用 start/end 继续读)`;
      }
      return out;
    },
  }),

  write_file: ({ executor }) => ({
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
    async execute({ path: p, content }: Record<string, any>) {
      if (!p || typeof p !== 'string') throw new Error('缺少 path 参数');
      const { bytes } = await executor.writeText(p, content ?? '');
      return `已写入 ${p}（${bytes} 字节）`;
    },
  }),

  run_command: ({ executor }) => ({
    name: 'run_command',
    description: '在工作区目录下执行一条 shell 命令（20 秒超时），适合跑测试、运行脚本、查看版本',
    parameters: {
      type: 'object',
      properties: { command: { type: 'string', description: '要执行的命令' } },
      required: ['command'],
    },
    async execute({ command }: Record<string, any>) {
      if (!command || typeof command !== 'string') throw new Error('缺少 command 参数');
      const result = await executor.runCommand(command);
      let out = `退出码: ${result.exitCode}\n`;
      if (result.stdout) out += `stdout:\n${result.stdout}`;
      if (result.stderr) out += `\nstderr:\n${result.stderr}`;
      if (result.timedOut) out += '\n(超时 20 秒，进程已被终止)';
      return out.length > MAX_OUTPUT ? `${out.slice(0, MAX_OUTPUT)}\n...(输出过长已截断，原长 ${out.length} 字符)` : out;
    },
  }),
};

/** 按配置里的工具名从目录装配工具定义；未知名字在启动时直接报错 */
export function createBuiltinTools(enabled: readonly string[], deps: ToolDeps): ToolDef[] {
  const unique = [...new Set(enabled)];
  return unique.map((name) => {
    const factory = catalog[name];
    if (!factory) throw new Error(`未知工具：${name}（可选：${TOOL_NAMES.join(' / ')}）`);
    return factory(deps);
  });
}
