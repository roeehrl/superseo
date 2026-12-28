/**
 * One raw file for a run that keeps its answers itself: an index with its parts, in the form of
 * packages/connectors/src/core/capture.ts, so that what reads a raw file and what removes it treat it as any other.
 * The frame does this for a run that asks through `run.ask`.
 */
import { orgFileKey } from '@superseo/api-contract/ports';
import { z } from 'zod';
import type { CollectorRun } from '../collecting/index.ts';

const indexSchema = z.object({ parts: z.array(z.string()) }).loose();
const content_type = 'application/json';

export interface OwnRaw {
  readonly key: string;
  /** Takes the parts of an answer that the host kept. */
  take(raw: { readonly key: string; readonly bytes: number }): Promise<void>;
  /** Keeps what was made of an answer, where the answer itself may not be kept. */
  put(asked: { readonly url: string; readonly body: unknown }, answer: unknown): Promise<void>;
  /** Writes the index and puts it on the run. Called after a failure too. */
  finish(): Promise<void>;
}

export function createOwnRaw(run: CollectorRun, provider: string, method: string): OwnRaw {
  const { files } = run.ctx.ports;
  const folder = `${provider}/${run.ctx.ids.next()}`;
  const key = orgFileKey(run.org_id, 'raw', `${folder}/index.json`);
  const parts: string[] = [];
  let bytes = 0;
  return {
    key,
    async take(raw) {
      const file = await files.get(raw.key);
      if (file === null) throw new Error('A raw answer that was just written is gone');
      const read: Uint8Array[] = [];
      for await (const part of file.body) read.push(part);
      parts.push(...indexSchema.parse(JSON.parse(Buffer.concat(read).toString('utf8'))).parts);
      bytes += raw.bytes;
      await files.remove(raw.key);
    },
    async put({ url, body }, answer) {
      const exchange = {
        request: { method: 'POST', url, body },
        response: { status: 200, headers: { 'content-type': content_type }, json: answer },
      };
      const written = Buffer.from(JSON.stringify(exchange));
      const part = orgFileKey(
        run.org_id,
        'raw',
        `${folder}/${String(parts.length + 1).padStart(4, '0')}.json`,
      );
      await files.put({ key: part, body: written, content_type });
      parts.push(part);
      bytes += written.length;
    },
    async finish() {
      if (parts.length === 0) return;
      const index = { provider, method, taken_at: run.ctx.clock.now().toISOString(), parts };
      await files.put({ key, body: Buffer.from(JSON.stringify(index)), content_type });
      run.keep({ key, bytes });
    },
  };
}
