import type { Clock } from '@superseo/api-contract/primitives';
import { redactValue } from '@superseo/connectors/redact';
import type { Log, LogFields } from './log.ts';

const levels = ['debug', 'info', 'warn', 'error'] as const;
type Level = (typeof levels)[number];

const said = (value: unknown): unknown =>
  value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value;

/**
 * One line of JSON for each entry, to the standard output unless told otherwise. What is named or shaped
 * like a credential is taken out of it (24 section 8).
 */
export function createLog(options: {
  level: Level;
  clock: Pick<Clock, 'now'>;
  fields?: LogFields;
  write?: (line: string) => void;
}): Log {
  const { level, clock, fields = {}, write = (line) => void process.stdout.write(line) } = options;
  const at = (own: Level) => (more: LogFields, message: string) => {
    if (levels.indexOf(own) < levels.indexOf(level)) return;
    const shown = Object.fromEntries(Object.entries(more).map(([key, value]) => [key, said(value)]));
    const line = redactValue({ message, ...fields, ...shown }) as LogFields;
    write(`${JSON.stringify({ at: clock.now().toISOString(), level: own, ...line })}\n`);
  };
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}
