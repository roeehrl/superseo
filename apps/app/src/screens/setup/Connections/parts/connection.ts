/** What the parts of this screen share about a connection. */

import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type Connection = DataOf<'main', 'connection.list'>['items'][number];
export type ConnectionDetail = DataOf<'main', 'connection.get'>;
export type Provider = DataOf<'main', 'connection.catalog'>['providers'][number];
export type ConnectionKind = Connection['kind'];

/** In the order of the page. */
export const kinds = ['source', 'numbers', 'network', 'mail'] as const satisfies readonly ConnectionKind[];

/** A person has to act. One that the person paused waits for nobody. */
export const isNeedy = ({ needs }: Connection): boolean => needs !== null && needs !== 'resume';

export const colourOf = {
  connecting: 'watch',
  healthy: 'fair',
  degraded: 'watch',
  lost: 'foul',
  paused: 'plain',
  removed: 'plain',
} as const satisfies Record<Connection['state'], State>;

/** What the person called it, beside the name of the provider. */
export const nameOf = ({ provider_name, label }: Pick<Connection, 'provider_name' | 'label'>): string =>
  label === '' || label === provider_name ? provider_name : `${provider_name} (${label})`;
