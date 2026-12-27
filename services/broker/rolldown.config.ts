/**
 * The two programs of the images, each as one file: what the images hold is then exactly what the program loads,
 * and no package of the API that it never uses. Everywhere else Node runs the source itself.
 */
import { defineConfig, type RolldownOptions } from 'rolldown';

export default defineConfig(
  Object.entries({ broker: 'src/main.ts', runner: 'src/runner/main.ts' }).map(
    ([name, input]): RolldownOptions => ({
      input: { [name]: input },
      platform: 'node',
      // `ws` looks for two native helpers and does without them.
      external: ['bufferutil', 'utf-8-validate'],
      output: {
        dir: 'dist',
        format: 'esm',
        sourcemap: true,
        codeSplitting: false,
        minify: false,
        cleanDir: false,
      },
    }),
  ),
);
