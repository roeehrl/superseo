/** What the parts of this screen share about a connector. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type ConnectorList = DataOf<'admin', 'connector.list'>;
export type Connector = ConnectorList['items'][number];
export type Detail = DataOf<'admin', 'connector.get'>;
export type Quota = Connector['quotas'][number];
export type DatedChange = ConnectorList['dated_changes'][number];

export const stateWords = {
  answering: 'adminConnectors.state.answering',
  failing: 'adminConnectors.state.failing',
  off: 'adminConnectors.state.off',
  unknown: 'adminConnectors.state.unknown',
} as const satisfies Record<Connector['state'], string>;

export const colourOf = {
  answering: 'fair',
  failing: 'foul',
  off: 'plain',
  unknown: 'plain',
} as const satisfies Record<Connector['state'], State>;

/** A provider with many servers has an app on each. */
export const nameOf = ({ name, host }: Pick<Connector, 'name' | 'host'>): string =>
  host === null ? name : `${name}, ${host}`;

/** The platform runs the service itself: it takes neither one text nor parts, so there is no key to set. */
export const needsNoKey = ({ takes }: Connector['key']): boolean =>
  takes.text === null && takes.parts.length === 0;
/** What a check can be run on, and what counts in the title. */
export const isReady = (key: Connector['key']): boolean => key.is_set || needsNoKey(key);

/** The readings that a change of a connector makes old. */
export const refresh = ['connector.list', 'connector.get'] as const;

/** Between two things of a line. */
export const dot = ' · ';
