/** To sign out, and what is said where it did not go through. */
import { ApiFault } from '@superseo/api-client';
import type { Refusal } from '@superseo/api-contract/primitives';
import { useState } from 'react';
import { FaultNote, RefusalNote } from '../answer/refusal.tsx';
import { useSignOut } from '../session/use-session.ts';
import { useFrameWords } from './words.ts';

export interface Leaving {
  readonly wrong: Refusal | ApiFault | null;
  leave(): Promise<void>;
}

export function useLeaving(): Leaving {
  const signOut = useSignOut();
  const [wrong, setWrong] = useState<Refusal | ApiFault | null>(null);
  return {
    wrong,
    async leave() {
      setWrong(null);
      try {
        const answer = await signOut();
        if (answer?.status === 'refused') setWrong(answer.refusal);
      } catch (error) {
        if (!(error instanceof ApiFault)) throw error;
        setWrong(error);
      }
    },
  };
}

export function StillIn({ leaving: { wrong, leave } }: { leaving: Leaving }) {
  const { t } = useFrameWords();
  if (wrong === null) return null;
  return wrong instanceof ApiFault ? (
    <FaultNote fault={wrong} about={t('shell.person.still_in')} onRetry={() => void leave()} />
  ) : (
    <RefusalNote refusal={wrong} />
  );
}
