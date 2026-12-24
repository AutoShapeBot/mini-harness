import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 架构守卫：把"解耦"从口头约定变成可回归的测试。
// 规则（见 AR RULES）：
//   core / tools     只能依赖 contracts 与自身；不许 node:、process.env、console
//   adapters         实现契约，可用 node:；不许 console
//   contracts        零依赖，只有类型
//   config           读环境与配置文件（唯一碰 .env 的地方）；只用 node:
//   runtime          唯一组合根，可以 import 所有区域；不许 console
//   cli              只允许 runtime.ts（+ 类型 contracts.ts）；不许直接 import adapter / core / config

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

type Area = 'core' | 'tools' | 'adapters' | 'config' | 'runtime' | 'cli' | 'contracts';

interface Rule {
  allowNode: boolean;
  relativeAllowed: (target: string) => boolean;
  forbidText: string[];
}

const RULES: Record<Area, Rule> = {
  core: {
    allowNode: false,
    relativeAllowed: (target) => target.startsWith('core/') || target === 'contracts.ts',
    forbidText: ['process.env', 'console.'],
  },
  tools: {
    allowNode: false,
    relativeAllowed: (target) => target.startsWith('tools/') || target === 'contracts.ts',
    forbidText: ['process.env', 'console.'],
  },
  adapters: {
    allowNode: true,
    relativeAllowed: (target) => target.startsWith('adapters/') || target === 'contracts.ts',
    forbidText: ['console.'],
  },
  contracts: {
    allowNode: false,
    relativeAllowed: () => false,
    forbidText: ['process.env', 'console.'],
  },
  config: {
    allowNode: true,
    relativeAllowed: () => false,
    forbidText: ['console.'],
  },
  runtime: {
    allowNode: true,
    relativeAllowed: () => true,
    forbidText: ['console.'],
  },
  cli: {
    allowNode: false,
    relativeAllowed: (target) => target === 'runtime.ts' || target === 'contracts.ts',
    forbidText: [],
  },
};

const IMPORT_RE = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s+['"]([^'"]+)['"]/gm;

function extractImports(code: string): string[] {
  const specs: string[] = [];
  for (const match of code.matchAll(IMPORT_RE)) {
    const spec = match[1] ?? match[2] ?? match[3];
    if (spec) specs.push(spec);
  }
  return specs;
}

function areaOf(rel: string): Area {
  if (rel === 'contracts.ts') return 'contracts';
  if (rel === 'config.ts') return 'config';
  if (rel === 'runtime.ts') return 'runtime';
  if (rel === 'cli.ts') return 'cli';
  const top = rel.split('/')[0];
  if (top === 'core' || top === 'tools' || top === 'adapters') return top;
  throw new Error(`未知区域：${rel}`);
}

async function listTs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listTs(abs)));
    else if (entry.name.endsWith('.ts')) out.push(abs);
  }
  return out;
}

test('架构守卫：依赖方向与 import 图', async () => {
  const files = await listTs(SRC);
  assert.ok(files.length >= 10, `src 下应有 >=10 个 .ts 文件，实际 ${files.length}`);

  const violations: string[] = [];
  for (const file of files) {
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    const area = areaOf(rel);
    const rule = RULES[area];
    const code = await fs.readFile(file, 'utf8');

    for (const snippet of rule.forbidText) {
      if (code.includes(snippet)) violations.push(`${rel} 出现了禁止的 "${snippet}"（区域 ${area}）`);
    }

    for (const spec of extractImports(code)) {
      if (spec.startsWith('node:')) {
        if (!rule.allowNode) violations.push(`${rel} 不应 import ${spec}`);
        continue;
      }
      if (spec.startsWith('.')) {
        const target = path.relative(SRC, path.resolve(path.dirname(file), spec)).replace(/\\/g, '/');
        if (target.startsWith('..')) {
          violations.push(`${rel} 引用了 src 之外：${spec}`);
          continue;
        }
        if (!rule.relativeAllowed(target)) violations.push(`${rel} 不应依赖 ${target}（区域 ${area}）`);
        continue;
      }
      violations.push(`${rel} 引入了外部包 ${spec}（本项目零依赖）`);
    }
  }

  assert.deepEqual(violations, []);
});
