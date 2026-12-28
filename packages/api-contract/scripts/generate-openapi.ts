/**
 * Writes the committed OpenAPI description from the contracts.
 *
 *   pnpm --filter @superseo/api-contract generate:openapi settings fact     the groups you built
 *   pnpm --filter @superseo/api-contract generate:openapi                   all of them
 *
 * A name that both servers have, such as `metric`, is written for both.
 */
import { type ServerName, servers, writeEnvelope, writePart } from './openapi-files.ts';

const wanted = process.argv.slice(2);
const known = new Set([...servers.main, ...servers.admin]);
const wrong = wanted.filter((name) => !known.has(name));
if (wrong.length > 0) {
  process.stderr.write(`No such group: ${wrong.join(', ')}\n`);
  process.exit(1);
}
for (const server of Object.keys(servers) as ServerName[]) {
  for (const group of servers[server]) {
    if (wanted.length === 0 || wanted.includes(group)) await writePart(server, group);
  }
}
if (wanted.length === 0) writeEnvelope();
