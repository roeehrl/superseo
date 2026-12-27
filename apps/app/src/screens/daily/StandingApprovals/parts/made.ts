import type { DataOf, InputOf } from '@superseo/screens/define';
import type { Form } from '@superseo/screens/form';
import { useEffect, useRef } from 'react';

type ProposeForm = Form<InputOf<'main', 'standing.propose'>, DataOf<'main', 'standing.propose'>>;

/** Opens what was proposed, once the form has let go of its edits: before that, leaving asks whether to lose them. */
export function useMade(form: ProposeForm, open: (standing: string) => void): void {
  const { now } = form.act;
  const made = now.state === 'ok' && !form.isDirty ? now.data.standing_approval.id : null;
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (made === null || opened.current === made) return;
    opened.current = made;
    open(made);
  });
}
