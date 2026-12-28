/** The table of `README.md`: every provider with how it connects, its reads and its writes, taken from the adapters. */
import { providers } from '@superseo/api-contract/manifest/providers';
import { z } from 'zod';
import type { Connector, Repeat } from '../src/core/adapter.ts';
import { loadConnectors } from '../src/core/load.ts';

export const readmeFile = new URL('../README.md', import.meta.url);

const begins = '<!-- The table is written by `pnpm --filter @superseo/connectors generate`. -->';
const ends = '<!-- Here the table ends. -->';

/** The names of the arguments of an operation, whatever is checked or changed around them. */
export function argumentsOf(schema: z.ZodType): string[] {
  if (schema instanceof z.ZodObject) return Object.keys(schema.shape);
  if (schema instanceof z.ZodUnion) {
    return [...new Set(schema.options.flatMap((option) => argumentsOf(option as z.ZodType)))];
  }
  if (schema instanceof z.ZodPipe) {
    const { in: first, out } = schema.def;
    return argumentsOf((first instanceof z.ZodTransform ? out : first) as z.ZodType);
  }
  throw new Error(`The arguments of an operation are an object, and not ${schema.def.type}`);
}

function connects(connector: Connector): string {
  const { connect, app, credential_place } = connector;
  if (connector.own_instance === true) return 'With nothing: the platform runs an instance of its own';
  // Such as the readers of a public page that count by the key of whoever asks.
  if (app !== undefined && (connect.kind === 'none' || credential_place === 'provider_apps')) {
    return `With the platform's own credential (\`${app}\`), set in the admin app`;
  }
  if (connect.kind === 'none') return 'With nothing: it is public';
  if (connect.kind === 'key') {
    const fields = connect.fields.map(({ label, required }) =>
      required ? label : `${label} (may be left out)`,
    );
    return `The customer gives: ${fields.join('; ')}`;
  }
  const own = app === undefined ? '' : `, with the platform's app \`${app}\``;
  const member =
    'member_connect' in connector ? '. A member also signs in, for what goes out in their name' : '';
  return connect.kind === 'app_install'
    ? `The customer installs the platform's app \`${app}\`${member}`
    : `A person consents on the provider's page (OAuth)${own}${member}`;
}

const again: Readonly<Record<Repeat, string>> = {
  safe: 'repeats',
  find: 'looks first',
  never: 'asks a person',
};

const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');

function lineOf(connector: Connector): string {
  const { provider, reads, writes } = connector;
  const name = providers.find(({ key }) => key === provider)?.name ?? provider;
  const readNames = Object.entries(reads).map(
    ([key, { args }]) => `\`${key}\`${argumentsOf(args).includes('cursor') ? ' (pages)' : ''}`,
  );
  const writeNames = Object.entries(writes).map(([key, { repeat }]) => `\`${key}\` (${again[repeat]})`);
  const cells = [
    `${name}<br>\`${provider}\``,
    connects(connector),
    readNames.join(', ') || 'None',
    writeNames.join(', ') || 'None',
  ];
  return `| ${cells.map(cell).join(' | ')} |`;
}

export async function renderReadme(now: string): Promise<string> {
  const connectors = [...(await loadConnectors())].sort((a, b) => a.provider.localeCompare(b.provider));
  const count = (kind: 'reads' | 'writes') =>
    connectors.reduce((all, connector) => all + Object.keys(connector[kind]).length, 0);
  const table = [
    `${connectors.length} providers, ${count('reads')} reads and ${count('writes')} writes.`,
    '',
    '| Provider | How it connects | Reads | Writes |',
    '|---|---|---|---|',
    ...connectors.map(lineOf),
  ].join('\n');
  const [before, after] = [now.indexOf(begins), now.indexOf(ends)];
  if (before < 0 || after < before) throw new Error('README.md has lost the two lines around its table');
  return `${now.slice(0, before + begins.length)}\n\n${table}\n\n${now.slice(after)}`;
}
