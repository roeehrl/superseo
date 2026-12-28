/** The sealed box of the vault, for a browser, a phone and Node. */
import { primitives } from '#primitives';
import { createSealedBoxes } from './sealed-box.ts';

export {
  BoxDoesNotOpen,
  type SealedFor,
  type SealingKeyPair,
  sealedToKeyId,
  shortestBox,
} from './sealed-box.ts';
export const { sealingKeyId, sealTo, openBox, readSealingKey } = createSealedBoxes(primitives);
