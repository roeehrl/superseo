/**
 * The headers of a web build as they are deployed: read from infra/web/web.caddy, so that a test holds the text
 * that production serves and no copy of it.
 */
import { readFileSync } from 'node:fs';

const text = readFileSync(new URL('../../../../infra/web/web.caddy', import.meta.url), 'utf8');

/** `args` are those of `import web_app <folder> <the API's host> <the file store's host>`. */
export function deployedHeaders(args: readonly [string, string, string]): ReadonlyMap<string, string> {
  const block = /\n\theader \{\n([^}]*?)\n\t\}/.exec(
    text.replace(/\{args\[(\d)\]\}/g, (_, n) => args[Number(n)] ?? ''),
  )?.[1];
  if (block === undefined) throw new Error('infra/web/web.caddy has no block of headers');
  const found = new Map<string, string>();
  for (const line of block.split('\n').map((one) => one.trim())) {
    if (line === '' || line.startsWith('#')) continue;
    const parts = /^([A-Za-z-]+) "([^"]*)"$/.exec(line);
    if (parts?.[1] === undefined || parts[2] === undefined) throw new Error(`Not a header: ${line}`);
    found.set(parts[1].toLowerCase(), parts[2]);
  }
  return found;
}
