/** `pnpm --filter @superseo/ui gallery [port]`: every piece of the kit in a browser, until it is stopped. */
import { serveGallery } from './server.ts';

const { address } = await serveGallery(Number(process.argv[2] ?? 6100));
console.log(address);
