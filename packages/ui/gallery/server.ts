import { fileURLToPath } from 'node:url';
import { createViteServer } from 'vitest/node';
import { galleryConfig } from './config.ts';

/** Serves the gallery on this machine. Vite comes with Vitest. */
export async function serveGallery(port: number) {
  const server = await createViteServer({
    ...galleryConfig,
    // What it makes of the packages is not kept beside those of the tests.
    cacheDir: fileURLToPath(new URL('../node_modules/.gallery', import.meta.url)),
    server: {
      host: '127.0.0.1',
      port,
      strictPort: port !== 0,
      hmr: false,
      watch: null,
      // The fonts and the packages are outside its own folder.
      fs: {
        strict: true,
        allow: [fileURLToPath(new URL('../../..', import.meta.url))],
        deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**'],
      },
    },
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (address === null || address === undefined || typeof address === 'string') throw new Error('No address');
  return { address: `http://127.0.0.1:${address.port}/`, close: () => server.close() };
}
