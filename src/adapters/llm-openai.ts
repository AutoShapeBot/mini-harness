import type { ChatMessage, Llm, LlmOptions, LlmResponse, Usage } from '../contracts.ts';

export class LlmError extends Error {}

export interface OpenAiLlmOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

// 模型通道：POST {baseUrl}/chat/completions（OpenAI 兼容协议），各家可换的只是这一层
export function createOpenAiLlm(options: OpenAiLlmOptions): Llm {
  const doFetch = options.fetchImpl ?? fetch;

  return async (messages: ChatMessage[], callOptions: LlmOptions = {}): Promise<LlmResponse> => {
    if (!options.apiKey) {
      throw new LlmError('缺少 DEEPSEEK_API_KEY：请把 .env.example 复制为 .env，并填入你的 key');
    }

    const body: Record<string, unknown> = { model: options.model, messages, stream: false };
    if (callOptions.tools?.length) {
      body.tools = callOptions.tools;
      body.tool_choice = 'auto';
    }

    const url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    let res: Awaited<ReturnType<typeof fetch>>;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${options.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: callOptions.signal ?? AbortSignal.timeout(options.timeoutMs ?? 120_000),
      });
    } catch (err) {
      throw new LlmError(`连不上模型接口 ${url}：${err instanceof Error ? err.message : String(err)}`);
    }

    const text = await res.text();
    if (!res.ok) {
      throw new LlmError(`模型接口返回 ${res.status}：${text.slice(0, 500)}`);
    }

    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      throw new LlmError(`响应不是合法 JSON：${text.slice(0, 300)}`);
    }

    const message = data?.choices?.[0]?.message as ChatMessage | undefined;
    if (!message) {
      throw new LlmError(`响应里没有 choices[0].message：${text.slice(0, 300)}`);
    }

    return { message, usage: (data?.usage ?? null) as Usage | null };
  };
}
