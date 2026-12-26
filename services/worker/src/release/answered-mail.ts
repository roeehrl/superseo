/** The mail that a draft answers, for a reader that has to know what was asked. Its text is in a file. */
import type { FileStore } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Answered } from '@superseo/guardrails';

/** More than any letter a person writes. The fence cuts what goes on. */
const bytesMost = 200_000;

export interface AnsweredMail {
  read(files: FileStore): Promise<Answered>;
}

export async function answeredMail(trx: Trx, versionId: string): Promise<AnsweredMail | null> {
  const mail = await trx
    .selectFrom('draft_versions as v')
    .innerJoin('drafts as d', 'd.id', 'v.draft_id')
    .innerJoin('mail_messages as m', 'm.thread_id', 'd.mail_thread_id')
    .leftJoin('files as f', 'f.id', 'm.body_file_id')
    .where('v.id', '=', versionId)
    .where('m.direction', '=', 'inbound')
    .select(['m.id', 'm.happened_at', 'f.r2_key as storage_key'])
    .orderBy('m.happened_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (mail === undefined) return null;
  const { id, happened_at: read_at, storage_key } = mail;
  return {
    async read(files) {
      const stored = storage_key === null ? null : await files.get(storage_key);
      // The reader must know the question. Without it nobody can say that this is an answer to it.
      if (stored === null) throw new Error(`The text of the mail ${id} is not there`);
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of stored.body) {
        parts.push(part);
        size += part.byteLength;
        if (size >= bytesMost) break;
      }
      return { from: 'reply', source: `mail ${id}`, text: Buffer.concat(parts).toString('utf8'), read_at };
    },
  };
}
