/**
 * The file of a video, in parts, over YouTube's resumable upload. A part that broke off is not guessed at:
 * YouTube is asked how much it has, and the rest is sent from there. Nothing is a video before the last byte
 * has arrived.
 *
 * A write has less than two minutes, and a big file takes longer. So a try stops in time and says
 * `in_progress`, and the next one with the same key goes on with the same upload. Its address is kept in the
 * memory of the program, as a token that is made from the credential is: a program that was started since, or
 * a credential that was renewed, begins the file anew.
 *
 * https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { problem, provider, uploadUrl, withQuotaOfItsOwn } from './client.ts';

/** Has to be a multiple of 256 KB. One part is held in memory at a time. */
export const partBytes = 8 * 1024 * 1024;
const partTimeoutMs = 60_000;
const mostTries = 5;
/** After that no further part is begun. The host ends a write after 100 seconds. */
const longestTryMs = 60_000;
/** YouTube says only that the address of an upload ends some time, and answers 404 from then on. */
const sessionLastsMs = 24 * 3_600_000;
const gone = 'upload_gone';
const cancelled = () =>
  new ConnectorError('cancelled', 'The upload to YouTube was cancelled', { provider, happened: 'unknown' });

export const madeSchema = z.object({ id: z.string().min(1) });
type Made = z.infer<typeof madeSchema>;

export interface VideoFile {
  readonly content_type: string;
  readonly size_bytes: number;
  open(): AsyncIterable<Uint8Array> | Promise<AsyncIterable<Uint8Array>>;
}

/** The bytes from `from` on, in parts of the same length, and a last one with what is left. */
async function* inParts(file: VideoFile, from: number, signal?: AbortSignal): AsyncGenerator<Uint8Array> {
  let held: Uint8Array[] = [];
  let size = 0;
  let skip = from;
  for await (const given of await file.open()) {
    if (signal?.aborted) throw cancelled();
    const bytes = given.subarray(Math.min(skip, given.length));
    skip -= given.length - bytes.length;
    if (bytes.length === 0) continue;
    held.push(bytes);
    size += bytes.length;
    if (size < partBytes) continue;
    const all = Buffer.concat(held);
    let at = 0;
    for (; size - at >= partBytes; at += partBytes) yield all.subarray(at, at + partBytes);
    held = [all.subarray(at)];
    size -= at;
  }
  if (size > 0) yield Buffer.concat(held);
}

type Reached = { readonly made: Made } | { readonly next: number };

/** How far YouTube has come. Without a `Range` it has nothing. */
const reached = (answer: { headers: Headers; body: Made | undefined }): Reached => {
  if (answer.body !== undefined) return { made: answer.body };
  const [, last] = /-(\d+)$/.exec(answer.headers.get('range') ?? '') ?? [];
  return { next: last === undefined ? 0 : Number(last) + 1 };
};

async function put(
  context: ConnectorContext,
  session: string,
  range: string,
  body: { type: string; bytes: Uint8Array },
  repeat: 'safe' | 'once',
): Promise<Reached> {
  try {
    return reached(
      await context.http.send({
        method: 'PUT',
        url: session,
        headers: { 'content-range': `bytes ${range}` },
        body,
        // 308 says that it waits for more, and has no body.
        also_ok: [308],
        answer: madeSchema.optional(),
        repeat,
        timeout_ms: partTimeoutMs,
      }),
    );
  } catch (error) {
    // The address of an upload ends after a time. No video was made, and another try begins anew.
    if (!isConnectorError(error, 'not_found')) throw error;
    throw new ConnectorError('unavailable', 'YouTube has given up this upload', { provider, code: gone });
  }
}

/** Sends the bytes from `from` on. Answers the video after the last ones, and null before that. */
async function sendPart(
  context: ConnectorContext,
  session: string,
  file: VideoFile,
  { bytes, from }: { bytes: Uint8Array; from: number },
): Promise<Made | null> {
  const { content_type: type, size_bytes: total } = file;
  const end = from + bytes.length;
  let at = from;
  for (let tried = 1; ; tried += 1) {
    let now: Reached;
    try {
      const range = `${at}-${end - 1}/${total}`;
      now = await put(context, session, range, { type, bytes: bytes.subarray(at - from) }, 'once');
    } catch (error) {
      const broke = error instanceof ConnectorError && ['unavailable', 'timeout'].includes(error.kind);
      if (!broke || error.happened === 'no' || tried >= mostTries) throw error;
      await context.clock.wait(tried * 1_000, context.signal);
      now = await put(context, session, `*/${total}`, { type, bytes: new Uint8Array() }, 'safe');
    }
    if ('made' in now) return now.made;
    if (now.next < from || now.next > end || (now.next === end && end === total) || tried >= mostTries) {
      throw problem('unavailable', 'YouTube lost a part of the upload');
    }
    if (now.next === end) return null;
    at = now.next;
  }
}

interface About {
  /** The same for every try of one write, and for no other. */
  readonly name: string;
  readonly parts: string;
  /** The video as YouTube describes one, without its file. */
  readonly video: unknown;
  readonly notify_subscribers: boolean;
}

/** The address that takes the file. It is one of the 100 uploads that the platform has a day. */
async function begin(context: ConnectorContext, file: VideoFile, about: About): Promise<string> {
  const { headers } = await withQuotaOfItsOwn('uploads', () =>
    context.http.send({
      method: 'POST',
      url: uploadUrl,
      query: { uploadType: 'resumable', part: about.parts, notifySubscribers: about.notify_subscribers },
      headers: {
        'x-upload-content-length': String(file.size_bytes),
        'x-upload-content-type': file.content_type,
      },
      json: about.video,
      answer: 'nothing',
    }),
  );
  const session = headers.get('location');
  if (session === null) throw problem('unexpected_answer', 'YouTube gave no address for the upload');
  return session;
}

/** Sends the file from `from` on, until it is there or `stopAt` has come. */
async function sendFile(
  context: ConnectorContext,
  session: string,
  file: VideoFile,
  given: { readonly from: number; readonly stopAt: number },
): Promise<Made> {
  const total = file.size_bytes;
  const isLate = () => context.clock.now().getTime() >= given.stopAt;
  const goesOn = (sent: number, waitMs = 0) =>
    new ConnectorError(
      'in_progress',
      `YouTube has ${sent} of the ${total} bytes. The next try goes on there`,
      {
        provider,
        happened: 'unknown',
        retry_at: new Date(context.clock.now().getTime() + waitMs),
      },
    );
  let from = given.from;
  // It has the whole file and has not said yet what it made of it.
  if (from >= total) throw goesOn(from, 60_000);
  try {
    for await (const bytes of inParts(file, from, context.signal)) {
      if (from + bytes.length > total) break;
      const made = await sendPart(context, session, file, { bytes, from });
      if (made !== null) return made;
      from += bytes.length;
      if (isLate()) throw goesOn(from);
    }
  } catch (error) {
    // The host ended the write in the middle of a part. What arrived of it counts.
    if (context.signal?.aborted && isLate()) throw goesOn(from);
    // A wait that is cancelled ends with the reason of the signal.
    if (context.signal?.aborted && !(error instanceof ConnectorError)) throw cancelled();
    throw error;
  }
  throw problem('invalid', 'The file of the video does not have the size that was said');
}

export async function uploadVideo(context: ConnectorContext, file: VideoFile, about: About): Promise<Made> {
  const stopAt = context.clock.now().getTime() + longestTryMs;
  for (let count = 1; ; count += 1) {
    let isNew = false;
    const session = await context.mint(`upload ${about.name} ${count}`, async () => {
      const value = await begin(context, file, about);
      isNew = true;
      return { value, expires_at: new Date(context.clock.now().getTime() + sessionLastsMs) };
    });
    try {
      let from = 0;
      if (!isNew) {
        const asked = { type: file.content_type, bytes: new Uint8Array() };
        const now = await put(context, session, `*/${file.size_bytes}`, asked, 'safe');
        if ('made' in now) return now.made;
        from = now.next;
      }
      return await sendFile(context, session, file, { from, stopAt });
    } catch (error) {
      // One of an earlier try that YouTube has forgotten or refuses: the file goes into a new one.
      const isOver =
        error instanceof ConnectorError &&
        (error.code === gone || (error.kind === 'invalid' && error.status !== null));
      if (isNew || !isOver) throw error;
    }
  }
}
