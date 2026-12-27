/**
 * Runs before each test file of a package with components. Node loads the packages of Expo and React Native
 * itself, by the rules that the web bundler has for them: `react-native` is react-native-web, a `.web.js` file
 * goes before the plain one, and a file that is no code, such as a picture, is its name. Their modules are
 * written for a bundler, with names that have no ending and imports of what is only a type, so each is turned
 * into CommonJS, as the bundler does.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

declare global {
  var superseoTestHooks: boolean | undefined;
}

const web = dirname(createRequire(`${process.cwd()}/package.json`).resolve('react-native-web/package.json'));
const instead: Readonly<Record<string, string>> = {
  'react-native': `${web}/dist/cjs/index.js`,
  '@react-native/assets-registry/registry': `${web}/dist/cjs/modules/AssetRegistry/index.js`,
};
const theirs = /node_modules[/\\](?:@expo[/\\]|expo[/\\-]|react-native-|@react-native[/\\])/;
const code = new Set(['', '.js', '.cjs', '.mjs', '.json', '.ts', '.tsx', '.node', '.wasm']);

/** The file a relative name stands for, as the web bundler reads it. */
function onTheWeb(path: string): string | undefined {
  const bare = path.replace(/\.js$/, '');
  return [`${bare}.web.js`, `${bare}.js`, path, join(path, 'index.web.js'), join(path, 'index.js')].find(
    (file) => existsSync(file) && extname(file) !== '',
  );
}

let compiler: typeof import('typescript') | undefined;

/** In a function of its own, because a file may name something of its own `module`. */
function toCommonJs(source: string): string {
  // Read when it is first needed: a test of plain components does without it, and it is large.
  compiler ??= createRequire(import.meta.url)('typescript') as typeof import('typescript');
  const { outputText } = compiler.transpileModule(source, {
    compilerOptions: {
      module: compiler.ModuleKind.CommonJS,
      target: compiler.ScriptTarget.ES2023,
      esModuleInterop: true,
      allowJs: true,
    },
  });
  return `(function (exports, require) {${outputText}\n})(exports, require);`;
}

/** A module for `import` around one that `require` loads, so that both are given the same one. */
function around(path: string): string {
  const module: unknown = createRequire(path)(path);
  const names = Object.keys(Object(module)).filter(
    (name) => name !== 'default' && /^[A-Za-z_$][\w$]*$/.test(name),
  );
  return [
    "import { createRequire } from 'node:module';",
    `const module = createRequire(${JSON.stringify(path)})(${JSON.stringify(path)});`,
    'export default module.__esModule ? module.default : module;',
    ...names.map((name, at) => `const _${at} = module.${name}; export { _${at} as ${name} };`),
  ].join('\n');
}

if (!globalThis.superseoTestHooks) {
  globalThis.superseoTestHooks = true;
  registerHooks({
    resolve(name, context, next) {
      // `require` takes a path and `import` an address.
      const at = (file: string) =>
        next(context.conditions.includes('require') ? file : pathToFileURL(file).href, context);
      const other = instead[name];
      if (other !== undefined) return at(other);
      const from = context.parentURL?.startsWith('file:') ? fileURLToPath(context.parentURL) : '';
      if (name.startsWith('.') && theirs.test(from)) {
        const file = onTheWeb(join(dirname(from), name));
        if (file !== undefined) return at(file);
      }
      return next(name, context);
    },
    load(url, context, next) {
      const path = url.startsWith('file:') ? fileURLToPath(url) : '';
      if (!code.has(extname(path))) {
        const source = `module.exports = ${JSON.stringify(path)};`;
        return { format: 'commonjs', shortCircuit: true, source };
      }
      if (extname(path) !== '.js' || !theirs.test(path)) return next(url, context);
      if (!context.conditions.includes('require')) {
        return { format: 'module', shortCircuit: true, source: around(path) };
      }
      const source = readFileSync(path, 'utf8');
      const asWritten = !/(?:^|\*\/|;)\s*(?:import|export)\b/m.test(source);
      return { format: 'commonjs', shortCircuit: true, source: asWritten ? source : toCommonJs(source) };
    },
  });
}
