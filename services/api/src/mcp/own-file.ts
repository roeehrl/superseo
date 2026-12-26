/**
 * Loads a picture for an image answer. The link comes out of an answer, and answers can hold text from
 * outside, so only an address that this platform makes is opened: its own API and its own file store.
 */
import type { Api } from '../wiring/define.ts';

export type OwnFileParts = Pick<Api, 'config' | 'fetch'>;

const loadFor = 10_000;

/** Whether the link leads to the platform's own files. */
export function isOwnLink({ config }: Pick<OwnFileParts, 'config'>, link: string): boolean {
  if (!URL.canParse(link)) return false;
  const { protocol, origin, hostname, username, password } = new URL(link);
  if (protocol !== 'https:' || username !== '' || password !== '') return false;
  const store = `${config.values.R2_ACCOUNT}.r2.cloudflarestorage.com`;
  return origin === config.apiOrigin || hostname === store || hostname.endsWith(`.${store}`);
}

export async function fetchOwnFile(
  parts: OwnFileParts,
  link: string,
  mostBytes: number,
): Promise<{ content_type: string; bytes: Uint8Array } | null> {
  if (!isOwnLink(parts, link)) return null;
  const response = await parts.fetch(link, { redirect: 'error', signal: AbortSignal.timeout(loadFor) });
  if (!response.ok || response.body === null) {
    await response.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    // Leaving the loop ends the download.
    if (size > mostBytes) return null;
    chunks.push(chunk);
  }
  const type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return { content_type: type, bytes: new Uint8Array(Buffer.concat(chunks)) };
}
