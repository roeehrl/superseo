/**
 * Compares infra/.env.example with what the programs read (chapter 25 section 5), and lists each difference:
 *
 * - a variable that a config.ts, a Compose file or a script of an image reads, and .env.example does not have;
 * - a variable of .env.example that nothing reads, that stands there twice, or that has no line above it which says
 *   what it is;
 * - a variable that a program reads, and infra/compose.yml neither gives it nor leaves to its default knowingly;
 * - a secret that infra/compose.yml names, and infra/images/app/secrets.ts neither makes nor asks for.
 *
 *   node scripts/check-environment.ts
 */
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, 'utf8');
const found = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(([, name = '']) => name);
/** YAML and shell: what a line says after its `#` is for people. */
const withoutComments = (text: string) => text.replace(/^\s*#.*$/gm, '');

const problems: string[] = [];
const example = 'infra/.env.example';
const stack = 'infra/compose.yml';

/** Variables that a program reads and the stack does not give it, each with the reason. */
const leftOut: Readonly<Record<string, string>> = {
  RELEASE: 'it is in the image',
  ROUTE_TABLE: 'infra/images/app/entry.sh sets it by the program that is started',
  BROKER_PROFILES_DIR: 'the volume is mounted where the default says',
  BROKER_WORK_DIR: 'the folder in memory is where the default says',
  BROKER_CHROMIUM: 'the browser is where the image puts it',
  PORT: 'every program listens on 8080',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'optional; infra/compose.tracing.yml sets it when tracing is enabled',
  OTEL_SERVICE_NAME: 'optional; infra/compose.tracing.yml sets it per service when tracing is enabled',
};
/** Names in a script or a Compose file that are its own, or belong to a program of somebody else. */
const notOurs =
  /^(?:PATH|HOME|PGDATA|POSTGRES_(?:DB|INITDB_ARGS)|TMPDIR|SHELL|NODE_ENV|CI|INIT_CWD|SUPERSEO_(?:DEV|DB|LOCAL|API)_\w+|TEST_DATABASE_URL|DATABASE_URL|ROLE_PASSWORDS_FILE)$/;
/** Optional overlay variables with safe defaults that may be documented in .env.example before the overlay itself is enabled. */
const optionalOverlayVars = new Set(['OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_SERVICE_NAME', 'WAL_POLL_MS']);

// ------------------------------------------------------------------------------------------------ what is read

/** Name of a variable to the files that read it. */
const readBy = new Map<string, Set<string>>();
const note = (name: string, file: string) => {
  if (!notOurs.test(name)) readBy.set(name, (readBy.get(name) ?? new Set()).add(file));
};

// A config.ts names each variable as a key of its schema. A line of code that reads one names it in full.
const configs = globSync('services/*/src/**/config.ts', { cwd: root }).sort();
if (configs.length === 0) problems.push('services: no config.ts was found');
for (const file of configs)
  for (const name of found(read(file), /^\s+([A-Z][A-Z0-9_]*):/gm)) note(name, file);
const programs = globSync('{services/*/src,infra/images}/**/*.ts', { cwd: root }).filter(
  (file) => !/(?:^|\/)(?:test|testing|node_modules)\/|\.test\.ts$/.test(file),
);
for (const file of programs) {
  for (const name of found(read(file), /\b(?:process\.env|env)\.([A-Z][A-Z0-9_]+)\b/g)) note(name, file);
}
for (const name of found(read('infra/images/app/logins.ts'), /^\s+(DATABASE_URL_\w+_FILE):/gm)) {
  note(name, 'infra/images/app/logins.ts');
}

// The Compose files take their values from .env, and docker compose itself reads one name there.
note('COMPOSE_FILE', 'docker compose');
const composeFiles = globSync('infra/compose*.yml', { cwd: root }).sort();
for (const file of composeFiles) {
  for (const name of found(withoutComments(read(file)), /(?<!\$)\$\{([A-Z][A-Z0-9_]*)/g)) note(name, file);
}

// What the stack gives a container: the keys in capitals, of which some are made for Caddy's file by its script.
const given = new Set(found(withoutComments(read(stack)), /^\s+([A-Z][A-Z0-9_]*):/gm));
for (const name of given) note(name, stack);
const caddyFiles = ['infra/Caddyfile', 'infra/web/web.caddy'];
const made = new Set(found(read('infra/images/web/entry.sh'), /\b([A-Z][A-Z0-9_]*)="/g));
for (const file of caddyFiles) {
  for (const name of new Set(found(withoutComments(read(file)), /\{\$([A-Z][A-Z0-9_]*)/g))) {
    if (!made.has(name)) note(name, file);
  }
}

// --------------------------------------------------------------------------------------- what .env.example has

const has = new Set<string>();
let said = false;
read(example)
  .split('\n')
  .forEach((line, index) => {
    const name = /^(?:# )?([A-Z][A-Z0-9_]*)=/.exec(line)?.[1];
    if (name === undefined) {
      // A ruled line is the title of a part, and says nothing of the variable after it.
      if (/^#\s*\S/.test(line)) said = !/^# -{10}/.test(line);
      else said = false;
      return;
    }
    if (has.has(name)) problems.push(`${example}:${index + 1}: ${name} stands here twice`);
    has.add(name);
    // One line may speak of the few that follow it at once.
    if (!said) problems.push(`${example}:${index + 1}: ${name} has no line above it that says what it is`);
  });

for (const [name, files] of [...readBy].sort(([a], [b]) => a.localeCompare(b))) {
  if (!has.has(name) && !optionalOverlayVars.has(name)) {
    problems.push(`${example}: ${name} is missing. It is read by ${[...files].join(', ')}`);
  }
}
for (const name of has) {
  if (!readBy.has(name) && !optionalOverlayVars.has(name)) {
    problems.push(`${example}: nothing reads ${name}`);
  }
}

// ----------------------------------------------------------------------------------- what the stack gives

/** Those of the runner are given by infra/runner/compose.yml, on its own machine. */
const onServer = configs.filter((file) => !file.includes('/runner/'));
const readOnServer = new Set(onServer.flatMap((file) => found(read(file), /^\s+([A-Z][A-Z0-9_]*):/gm)));
for (const name of readOnServer) {
  if (!given.has(name) && !Object.hasOwn(leftOut, name)) {
    problems.push(`${stack}: gives nobody ${name}, which ${[...(readBy.get(name) ?? [])].join(', ')} reads`);
  }
}
/** What `x-shared` and `x-main` give goes to a program that refuses a variable it does not know. */
const blocks = withoutComments(read(stack)).split(/^(?=x-[\w-]+:)/m);
for (const block of blocks.filter((text) => /^x-(?:shared|main):/.test(text))) {
  const own = block.split(/^services:/m)[0] ?? '';
  for (const name of found(own, /^ {2}([A-Z][A-Z0-9_]*):/gm)) {
    if (!readOnServer.has(name)) {
      problems.push(
        `${stack}: gives ${name} to programs that refuse to start with it, since no config.ts has it`,
      );
    }
  }
}

const secrets = read('infra/images/app/secrets.ts');
for (const file of composeFiles) {
  for (const name of found(withoutComments(read(file)), /^ {2}(\w+): \{ file: '/gm)) {
    const base = name.startsWith('database_url_') ? 'database_url_' : name;
    if (!secrets.includes(base)) problems.push(`${file}: nothing makes or asks for the secret ${name}`);
  }
}

if (problems.length > 0) {
  process.stderr.write(`${problems.join('\n')}\n`);
  process.exitCode = 1;
}
