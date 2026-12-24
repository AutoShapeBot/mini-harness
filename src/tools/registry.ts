import type { ToolDef, ToolHost, ToolSchema } from '../contracts.ts';

/** 工具宿主：schemas 给模型看；run 负责参数解析与错误包装（永不以异常形式抛给循环） */
export function createToolHost(tools: ToolDef[]): ToolHost {
  const byName = new Map<string, ToolDef>();
  for (const tool of tools) byName.set(tool.name, tool);

  const schemas: ToolSchema[] = tools.map((tool) => ({
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  }));

  return {
    schemas,
    async run(name, argsJson) {
      const def = byName.get(name);
      if (!def) return `错误：没有名为 ${name} 的工具`;

      let args: Record<string, any>;
      try {
        args = argsJson ? JSON.parse(argsJson) : {};
      } catch {
        return `错误：参数不是合法 JSON：${String(argsJson).slice(0, 200)}`;
      }
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        return '错误：参数必须是 JSON 对象';
      }

      try {
        return await def.execute(args);
      } catch (err) {
        // 工具失败也变成"观察结果"还给模型，让它自己决定下一步
        return `错误：${err instanceof Error ? err.message : String(err)}`;
      }
    },
  };
}
