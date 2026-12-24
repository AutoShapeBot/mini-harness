import fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentEvent, EventStore } from '../contracts.ts';

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/** JSONL 事件存储：每个会话一个 <id>.jsonl，一行一个事件（append-only） */
export function createJsonlStore(dir: string): EventStore {
  const root = path.resolve(dir);

  function fileOf(sessionId: string): string {
    if (!SAFE_ID.test(sessionId)) throw new Error(`非法会话 id：${sessionId}`);
    return path.join(root, `${sessionId}.jsonl`);
  }

  return {
    async append(event) {
      await fs.mkdir(root, { recursive: true });
      await fs.appendFile(fileOf(event.sessionId), `${JSON.stringify(event)}\n`, 'utf8');
    },

    async read(sessionId) {
      let text: string;
      try {
        text = await fs.readFile(fileOf(sessionId), 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
        throw err;
      }
      return text
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line) as AgentEvent);
    },
  };
}
