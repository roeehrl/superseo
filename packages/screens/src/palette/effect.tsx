import type { Effect } from '@superseo/api-contract/registry';
import { Tag } from '@superseo/ui';

/** The effect of an operation, as its line has it. It is a name of the registry and is not translated. */
export const EffectTag = ({ effect }: { effect: Effect }) => (
  <Tag look={effect === 'DANGER' ? 'ink' : effect === 'WRITE' ? 'land' : 'plain'}>{effect}</Tag>
);
