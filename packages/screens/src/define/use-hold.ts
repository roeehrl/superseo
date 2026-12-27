import { useEffect } from 'react';
import { useEngine } from './engine.ts';
import type { HoldReason } from './holds.ts';

/**
 * While it is on, no agent moves the page away: `useHold('dialog', isOpen)`. A form with edits, a confirmation and
 * a field that is typed in hold by themselves. A dialog of a page's own says it here (18a section 6).
 */
export function useHold(reason: HoldReason, isOn: boolean): void {
  const { holds } = useEngine();
  useEffect(() => (isOn ? holds.hold(reason) : undefined), [holds, reason, isOn]);
}
