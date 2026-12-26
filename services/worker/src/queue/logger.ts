/** graphile-worker's messages, as lines of the worker's own log. Payloads are never in one. */
import type { Log } from '@superseo/api';
import { Logger } from 'graphile-worker';

export const queueLogger = (log: Log): Logger =>
  new Logger(() => (level, message) => {
    // It logs each failed job with its stack. The runner has logged that already, with what may be said.
    if (message.startsWith('Failed task')) return;
    const line = message.split('\n', 1)[0] ?? '';
    if (level === 'error') log.error({ part: 'queue' }, line);
    else if (level === 'warning') log.warn({ part: 'queue' }, line);
    else log.debug({ part: 'queue' }, line);
  });
