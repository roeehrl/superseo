import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ViteUserConfig } from 'vitest/config';

const require = createRequire(import.meta.url);

/** A package may name a file with its ending. The web's file goes before that one too. */
const webFiles = {
  name: 'web-files-first',
  resolveId(name: string, importer: string | undefined) {
    if (importer === undefined || !name.startsWith('.') || !importer.includes('node_modules')) return null;
    const file = `${join(dirname(importer), name).replace(/\.js$/, '')}.web.js`;
    return existsSync(file) ? file : null;
  },
};

/** The same rules as Metro has for the web build: react-native-web, and the web's file before the others. */
export const galleryConfig: ViteUserConfig & { configFile: false } = {
  configFile: false,
  root: fileURLToPath(new URL('.', import.meta.url)),
  logLevel: 'warn',
  define: {
    __DEV__: 'false',
    'process.env.EXPO_OS': '"web"',
    'process.env.NODE_ENV': '"production"',
    global: 'globalThis',
  },
  plugins: [webFiles],
  // The packages name things of a phone that react-native-web does not have, and never use them here.
  optimizeDeps: { entries: ['main.tsx'], rolldownOptions: { plugins: [webFiles], shimMissingExports: true } },
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: require.resolve('react-native-web/dist/index.js') },
      {
        find: '@react-native/assets-registry/registry',
        replacement: require.resolve('react-native-web/dist/modules/AssetRegistry/index.js'),
      },
    ],
    extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
  },
};
