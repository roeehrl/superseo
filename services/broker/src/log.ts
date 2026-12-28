/** The log of the broker: one line of JSON for each entry, like that of the servers (25 section 10). */
import type { Clock } from '@superseo/api-contract/primitives';
import { redactValue } from '@superseo/connectors/redact';

type Fields = Readonly<Record<string, unknown>>;
type Write = (fields: Fields, message: string) => void;
/** Ids, counts and outcomes. Never text of a page, never what was typed, never an address with its query. */
export interface Log {
  readonly debug: Write;
  readonly info: Write;
  readonly warn: Write;
  readonly error: Write;
}

const levels = ['debug', 'info', 'warn', 'error'] as const;
export type Level = (typeof levels)[number];

const said = (value: unknown): unknown =>
  value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value;

export function createLog(options: {
  readonly level: Level;
  readonly clock: Pick<Clock, 'now'>;
  readonly fields?: Fields;
  readonly write?: (line: string) => void;
}): Log {
  const { level, clock, fields = {}, write = (line) => void process.stdout.write(line) } = options;
  const at =
    (own: Level): Write =>
    (more, message) => {
      if (levels.indexOf(own) < levels.indexOf(level)) return;
      const shown = Object.fromEntries(Object.entries(more).map(([key, value]) => [key, said(value)]));
      const line = redactValue({ message, ...fields, ...shown }) as Fields;
      write(`${JSON.stringify({ at: clock.now().toISOString(), level: own, ...line })}\n`);
    };
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}
