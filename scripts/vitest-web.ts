/**
 * The Vitest project of a package with components: @superseo/ui, @superseo/screens and both apps. Its
 * vitest.config.ts is `export default webProject(import.meta.url)`. A component is rendered in happy-dom through
 * react-native-web, as in the web build, and `#platform/*` is the web side.
 */
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineProject, type UserProjectConfigExport } from 'vitest/config';

export function webProject(configUrl: string): UserProjectConfigExport {
  const require = createRequire(configUrl);
  return defineProject({
    root: dirname(fileURLToPath(configUrl)),
    define: { __DEV__: 'true', 'process.env.EXPO_OS': '"web"' },
    resolve: {
      // The same file that the setup gives to the packages Node loads, so there is one react-native-web.
      alias: [{ find: /^react-native$/, replacement: require.resolve('react-native-web') }],
    },
    test: {
      environment: 'happy-dom',
      // The testing library takes a rendered component away after each test only when it finds these.
      globals: true,
      setupFiles: [fileURLToPath(new URL('./vitest-web-setup.ts', import.meta.url))],
      // Everything installed is loaded by Node, with the rules of the setup file. Vite reads our own source.
      server: { deps: { external: [/[/\\]node_modules[/\\]/] } },
      exclude: ['**/node_modules/**', 'dist/**', 'e2e/**'],
    },
  });
}
