// 模型通道：只管一件事——把 messages 发给模型，拿回一条 assistant 消息。
// 用的是各家都兼容的 OpenAI 协议： POST {baseUrl}/chat/completions
import { config } from './config.js';

export class LlmError extends Error {}

export async function chat(messages, { tools } = {}) {
  if (!config.apiKey) {
    throw new LlmError('缺少 DEEPSEEK_API_KEY：请把 .env.example 复制为 .env，并填入你的 key');
  }

  const body = { model: config.model, messages, stream: false };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const url = config.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    throw new LlmError(`连不上模型接口 ${url}：${err.message}`);
  }

  const text = await res.text();
  if (!res.ok) {
    throw new LlmError(`模型接口返回 ${res.status}：${text.slice(0, 500)}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new LlmError(`响应不是合法 JSON：${text.slice(0, 300)}`);
  }

  const message = data.choices?.[0]?.message;
  if (!message) {
    throw new LlmError(`响应里没有 choices[0].message：${text.slice(0, 300)}`);
  }

  return { message, usage: data.usage ?? null };
}
