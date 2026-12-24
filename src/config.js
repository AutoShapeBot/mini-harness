// 所有"可调的东西"集中在这里。别的文件不直接读环境变量。
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Node 22 自带 .env 加载：项目根目录有 .env 就自动读进来（没有也不报错）
try {
  process.loadEnvFile(path.join(ROOT_DIR, '.env'));
} catch {
  // 没有 .env 文件时忽略，下面缺 key 会有友好提示
}

export const config = {
  apiKey: process.env.DEEPSEEK_API_KEY ?? '',
  baseUrl: process.env.MH_BASE_URL ?? 'https://api.deepseek.com',
  model: process.env.MH_MODEL ?? 'deepseek-chat',
  // 模型"唯一能碰的目录"
  workspaceDir: process.env.MH_WORKSPACE
    ? path.resolve(process.env.MH_WORKSPACE)
    : path.join(ROOT_DIR, 'workspace'),
  maxSteps: Number(process.env.MH_MAX_STEPS ?? 12),
};
