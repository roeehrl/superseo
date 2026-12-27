import type { Effect, Release } from '@superseo/api-contract/registry';
import { Chip, Tag } from '@superseo/ui';

/** The effect of an operation, as its line has it. It is a name of the registry and is not translated. */
export const EffectTag = ({ effect }: { effect: Effect }) => (
  <Tag look={effect === 'DANGER' ? 'ink' : effect === 'WRITE' ? 'shallows' : 'plain'}>{effect}</Tag>
);

/**
 * How it is released, by the name that the registry has for it: amber where the caller confirms, and the person's own
 * colour where a person lets it go. A line that runs at once has none.
 */
export const ReleaseChip = ({ release }: { release: Release }) =>
  release === 'none' ? null : (
    <Chip state={release === 'person' ? 'magenta' : 'watch'}>{release.replaceAll('_', ' ')}</Chip>
  );
