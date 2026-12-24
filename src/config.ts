import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 组合配置（mini-harness.config.json）：决定装哪些能力，而不是密钥 */
export interface CompositionConfig {
  provider?: string;
  model?: string;
  baseUrl?: string;
  maxSteps?: number;
  tools?: string[];
  context?: string[];
}

export const DEFAULT_COMPOSITION: Required<CompositionConfig> = {
  provider: 'openai',
  model: 'deepseek-chat',
  baseUrl: 'https://api.deepseek.com',
  maxSteps: 12,
  tools: ['list_files', 'read_file', 'write_file', 'run_command'],
  context: ['system', 'agents_md'],
};

export interface AppConfig extends Required<CompositionConfig> {
  apiKey: string;
  workspaceDir: string;
  dataDir: string;
  configFile: string | null;
}

function assertStringArray(value: unknown, field: string, file: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`配置文件 ${file} 的 ${field} 必须是字符串数组`);
  }
  return value as string[];
}

function normalizeComposition(raw: Record<string, unknown>, file: string): CompositionConfig {
  const out: CompositionConfig = {};
  for (const key of ['provider', 'model', 'baseUrl'] as const) {
    const value = raw[key];
    if (value !== undefined) {
      if (typeof value !== 'string' || !value.trim()) throw new Error(`配置文件 ${file} 的 ${key} 必须是非空字符串`);
      out[key] = value;
    }
  }
  if (raw.maxSteps !== undefined) {
    if (typeof raw.maxSteps !== 'number' || !Number.isInteger(raw.maxSteps) || raw.maxSteps < 1) {
      throw new Error(`配置文件 ${file} 的 maxSteps 必须是正整数`);
    }
    out.maxSteps = raw.maxSteps;
  }
  if (raw.tools !== undefined) out.tools = assertStringArray(raw.tools, 'tools', file);
  if (raw.context !== undefined) out.context = assertStringArray(raw.context, 'context', file);
  return out;
}

/**
 * 读配置，优先级（低 → 高）：
 *   内置默认值  <  mini-harness.config.json（或 MH_CONFIG 指定的文件）  <  环境变量（.env）
 * 密钥只从环境变量读（DEEPSEEK_API_KEY），不进配置文件。
 */
export function loadConfig(configFile?: string): AppConfig {
  try {
    process.loadEnvFile(path.join(ROOT_DIR, '.env'));
  } catch {
    // 没有 .env 也能跑；缺 key 会在调模型时友好报错
  }

  const env = process.env;
  const explicit = configFile ?? env.MH_CONFIG;
  const defaultFile = path.join(ROOT_DIR, 'mini-harness.config.json');
  const file = explicit ? path.resolve(explicit) : defaultFile;

  let fromFile: CompositionConfig = {};
  let fileExists = false;
  if (explicit) {
    if (!fs.existsSync(file)) throw new Error(`找不到配置文件：${file}`);
    fileExists = true;
  } else if (fs.existsSync(file)) {
    fileExists = true;
  }
  if (fileExists) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      throw new Error(`配置文件不是合法 JSON（${file}）：${err instanceof Error ? err.message : String(err)}`);
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`配置文件 ${file} 顶层必须是对象`);
    }
    fromFile = normalizeComposition(raw as Record<string, unknown>, file);
  }

  const composition: Required<CompositionConfig> = { ...DEFAULT_COMPOSITION, ...fromFile };
  if (env.MH_MODEL) composition.model = env.MH_MODEL;
  if (env.MH_BASE_URL) composition.baseUrl = env.MH_BASE_URL;
  if (env.MH_MAX_STEPS !== undefined && env.MH_MAX_STEPS !== '') {
    const n = Number(env.MH_MAX_STEPS);
    if (!Number.isInteger(n) || n < 1) throw new Error(`MH_MAX_STEPS 必须是正整数（当前：${env.MH_MAX_STEPS}）`);
    composition.maxSteps = n;
  }

  return {
    ...composition,
    apiKey: env.DEEPSEEK_API_KEY ?? '',
    workspaceDir: env.MH_WORKSPACE ? path.resolve(env.MH_WORKSPACE) : path.join(ROOT_DIR, 'workspace'),
    dataDir: env.MH_DATA_DIR ? path.resolve(env.MH_DATA_DIR) : path.join(ROOT_DIR, 'data'),
    configFile: fileExists ? file : null,
  };
}
