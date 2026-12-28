/** Finds the engines by the names of their files. A new file is a new engine, and no list is edited. */
import { existsSync, readdirSync } from 'node:fs';
import { answerEngineSchema, type AnswerEngine as EngineKey } from '@superseo/api-contract/manifest/metrics';
import type { AnswerEngine } from './engine.ts';

const folder = new URL('./engines/', import.meta.url);

export interface Engines {
  /** The adapter of an engine, or null while none was written for it. */
  get(key: EngineKey, access: AnswerEngine['access']): AnswerEngine | null;
}

export async function loadEngines(from: URL = folder): Promise<Engines> {
  const found = new Map<string, AnswerEngine>();
  const files = existsSync(from)
    ? readdirSync(from).filter((name) => /^[a-z_]+(\.api)?\.ts$/.test(name))
    : [];
  for (const file of files) {
    const { default: engine } = (await import(new URL(file, from).href)) as { default: AnswerEngine };
    const [key, api] = file.split('.');
    const access = api === 'api' ? 'api' : 'browser';
    if (engine.key !== answerEngineSchema.parse(key) || engine.access !== access) {
      throw new Error(`${file} holds the engine ${engine.key} by the ${engine.access}`);
    }
    found.set(`${engine.key}:${access}`, engine);
  }
  return { get: (key, access) => found.get(`${key}:${access}`) ?? null };
}
