/** Whether the services work: the health route of the API, which is no operation (chapter 20 section 5). */
import type { Engine } from '../../define/engine.ts';

export interface Health {
  /** `down`: the API answers, and its database or its queue does not. `away`: nothing answers. */
  readonly state: 'normal' | 'down' | 'away';
  readonly checked_at: string;
}

export async function readHealth({ platform, config, clock }: Engine): Promise<Health> {
  const state = await platform.fetch(`${config.apiOrigin}/readyz`, { credentials: 'omit' }).then(
    ({ ok }) => (ok ? ('normal' as const) : ('down' as const)),
    () => 'away' as const,
  );
  return { state, checked_at: clock.now().toISOString() };
}
