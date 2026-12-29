/** The answer to an act, beside the control that asked for it. Chapter 20 section 2, chapter 01 section 7. */

import {
  Announce,
  Button,
  type ButtonProps,
  Hidden,
  Link,
  Modal,
  Note,
  Row,
  Spinner,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import type { ActState } from '../data/act.ts';
import { type Act, useActOperation } from '../data/use-act.ts';
import { useEngine } from '../define/engine.ts';
import { useHold } from '../define/use-hold.ts';
import type { Form } from '../form/use-form.ts';
import { FaultNote, RefusalNote } from './refusal.tsx';

type StateOf<Name extends ActState<unknown>['state']> = Extract<ActState<unknown>, { state: Name }>;
// biome-ignore lint/suspicious/noExplicitAny: an act of any operation is drawn the same way
type AnyAct = Act<any, any>;

/**
 * What a `DANGER` act would do, before it does it. The button says the act. Focus begins at the title, so Enter
 * does not run it, and no key does (18a section 5).
 */
function ConfirmDialog({
  act,
  would,
  label,
}: {
  act: AnyAct;
  would: StateOf<'asks'>['would'];
  label: string;
}) {
  const { words } = useEngine();
  useHold('dialog', true);
  const cost = would.cost_micros;
  return (
    <Modal
      open
      strict
      size="small"
      title={label}
      closeLabel={words('answer.close')}
      onClose={act.close}
      anchor="confirm"
      footer={
        <>
          <Button label={words('answer.cancel')} onPress={act.close} />
          <Button
            label={label}
            kind="danger"
            anchor="confirm-yes"
            call={{ operation: act.operation, input: act.asked() ?? {} }}
            onPress={() => void act.confirm()}
          />
        </>
      }
    >
      <Stack gap={8}>
        <Text>{would.what}</Text>
        {cost === undefined ? null : (
          <Text>{words('answer.confirm_costs', { cost: words.format.money(cost) })}</Text>
        )}
      </Stack>
    </Modal>
  );
}

/** "Goes out by itself under ...", with the way to stop it while it has not left. */
function ReleasedNote({ under, name }: { under: StateOf<'released'>['under']; name: string | undefined }) {
  const engine = useEngine();
  const { words, clock } = engine;
  const stop = useActOperation('approval.cancel', { refresh: ['approval.list', 'approval.get'] });
  const link = engine.inside(under.link);
  const isStopped = stop.now.state === 'ok';
  const hasLeft = new Date(under.leaves_at).getTime() <= clock.now().getTime();
  return (
    <Stack gap={8}>
      <Note
        state={isStopped ? 'plain' : 'sea'}
        title={
          isStopped
            ? words('answer.stopped')
            : name === undefined
              ? words('answer.released')
              : words('answer.released_named', { name })
        }
        told
        anchor="released"
        actions={
          isStopped || hasLeft ? null : (
            <Button
              label={words('answer.stop_it')}
              size="small"
              busy={stop.isBusy}
              disabled={stop.whyNot !== null}
              reason={stop.whyNot ?? undefined}
              call={{ operation: 'approval.cancel', input: { approval_id: under.approval_id } }}
              onPress={() => void stop.act({ approval_id: under.approval_id })}
            />
          )
        }
      >
        <Stack gap={4}>
          {isStopped ? null : (
            <Text>{words('answer.leaves_at', { at: words.format.dateTime(under.leaves_at) })}</Text>
          )}
          {link === null ? null : <Link href={link}>{words('answer.open_standing')}</Link>}
        </Stack>
      </Note>
      <ActAnswer act={stop} label={words('answer.stop_it')} />
    </Stack>
  );
}

/** Undo, where the act was a decision that can be taken back. */
function UndoLine({ decisionId, onUndone }: { decisionId: string; onUndone: () => void }) {
  const { words } = useEngine();
  const undo = useActOperation('decision.undo', { refresh: ['decision.list'], onDone: onUndone });
  if (undo.now.state === 'ok') return <Note title={words('answer.undone')} told anchor="undone" />;
  return (
    <Stack gap={8}>
      <Row wrap>
        <Button
          label={words('answer.undo')}
          kind="ghost"
          size="small"
          anchor="undo"
          busy={undo.isBusy}
          disabled={undo.whyNot !== null}
          reason={undo.whyNot ?? undefined}
          call={{ operation: 'decision.undo', input: { decision_id: decisionId } }}
          onPress={() => void undo.act({ decision_id: decisionId })}
        />
      </Row>
      <ActAnswer act={undo} label={words('answer.undo')} />
    </Stack>
  );
}

export interface ActAnswerProps {
  readonly act: AnyAct;
  /** The act in words, as on its button: "Retire the lesson". It is the title and the button of the dialog. */
  readonly label: string;
  /** What to say when it was done. Without it only a screen reader is told. */
  readonly done?: string | undefined;
  /** The decision that Undo takes back, where the answer names one that can be undone. */
  readonly undo?: ((data: never) => string | null) | undefined;
  /** The name of the standing approval, where the page knows it. */
  readonly standing?: ((id: string) => string | undefined) | undefined;
}

export function ActAnswer({
  act,
  label,
  done,
  undo,
  standing,
  about,
}: ActAnswerProps & {
  /** One row of the act. Without it, what the act did last. */
  readonly about?: object | undefined;
}): ReactNode {
  const engine = useEngine();
  const { words } = engine;
  const { colors } = useTheme();
  const [undoneFor, setUndoneFor] = useState<string | null>(null);
  const now = (about === undefined ? act.now : act.stateOf(about)) as ActState<unknown>;
  const isOk = now.state === 'ok';
  const decisionId = isOk ? (undo?.(now.data as never) ?? null) : null;
  const isUndone = decisionId !== null && undoneFor === decisionId;
  let body: ReactNode = null;
  switch (now.state) {
    case 'idle':
      break;
    case 'busy':
      body = (
        <View
          role="status"
          aria-live="polite"
          testID="busy"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <Spinner size={12} color={colors.ink2} />
          <Text size="small" tone="dim">
            {words('answer.working')}
          </Text>
        </View>
      );
      break;
    case 'asks':
      body = <ConfirmDialog act={act} would={now.would} label={label} />;
      break;
    case 'ok':
      if (decisionId !== null)
        body = <UndoLine decisionId={decisionId} onUndone={() => setUndoneFor(decisionId)} />;
      break;
    case 'released':
      body = <ReleasedNote under={now.under} name={standing?.(now.under.standing_approval_id)} />;
      break;
    case 'waits': {
      const { link, expires_at } = now.approval;
      const safeLink = engine.inside(link);
      body = (
        <Note state="magenta" title={words('answer.waits')} told anchor="waits">
          <Stack gap={4}>
            <Text>{words('answer.waits_until', { at: words.format.dateTime(expires_at) })}</Text>
            {safeLink === null ? null : <Link href={safeLink}>{words('answer.open_request')}</Link>}
          </Stack>
        </Note>
      );
      break;
    }
    case 'refused':
      body = <RefusalNote refusal={now.refusal} />;
      break;
    case 'failed':
      body = (
        <FaultNote fault={now.fault} about={words('fault.about')} onRetry={() => void act.retry(about)} />
      );
      break;
    case 'no_lock':
      body = <Note state="foul" title={words('phone.no_lock')} told anchor="no-lock" />;
      break;
  }
  return (
    <>
      <Announce>
        {isOk && !isUndone ? (
          done === undefined && decisionId === null ? (
            <Hidden>{words('answer.done')}</Hidden>
          ) : (
            <Text>{done ?? words('answer.done')}</Text>
          )
        ) : null}
      </Announce>
      {body}
    </>
  );
}

type ButtonOnly = Omit<ButtonProps, 'onPress' | 'busy' | 'reason' | 'call' | 'href'>;

export type ActButtonProps<Input> = ButtonOnly &
  Omit<ActAnswerProps, 'act' | 'label'> & {
    /** Off for a reason of the page's own, such as "Nothing changed". */
    readonly reason?: string | undefined;
    /** The page draws `ActAnswer` in another place, because the row of this button may go with the act. */
    readonly elsewhere?: boolean | undefined;
  } & (
    | { readonly act: Act<unknown, Input>; readonly input: Input; readonly form?: undefined }
    // biome-ignore lint/suspicious/noExplicitAny: a form of any operation is sent the same way
    | { readonly form: Form<any, any>; readonly act?: undefined; readonly input?: undefined }
  );

/**
 * The button of an act, off with the reason beside it where the person cannot do it, and under it what was answered.
 *
 *   <ActButton act={retire} input={{ lesson_id }} label={t('lessons.retire')} kind="danger" />
 *   <ActButton form={form} label={t('lessons.save')} kind="ink" />
 */
export function ActButton<Input>({
  act: given,
  input,
  form,
  done,
  undo,
  standing,
  reason,
  disabled = false,
  elsewhere = false,
  ...button
}: ActButtonProps<Input>) {
  const act: AnyAct = form === undefined ? given : form.act;
  const why = act.whyNot ?? reason;
  const isMine = form !== undefined || act.isAbout(input);
  const { now } = act;
  // The act went on to another row, and this one never got its answer. Its retry is here, wherever the last is told.
  const isLeft = form === undefined && !isMine && act.stateOf(input).state === 'failed';
  // The form says it at the field.
  const isAtField = form !== undefined && now.state === 'refused' && now.refusal.field !== undefined;
  return (
    <Stack gap={8}>
      <Button
        {...button}
        busy={act.isBusy && isMine}
        disabled={disabled || why !== undefined || (act.isBusy && !isMine)}
        reason={why}
        call={{ operation: act.operation, input: form === undefined ? input : form.shown }}
        onPress={() => (form === undefined ? void act.act(input) : form.submit())}
      />
      {form === undefined || form.stray.length === 0 ? null : (
        <Note state="foul" title={form.stray.join('. ')} told anchor="form-error" />
      )}
      {isLeft ? <ActAnswer act={act} about={input as object} label={button.label} /> : null}
      {elsewhere || !isMine || (isAtField && now.refusal.reason === 'invalid') ? null : (
        <ActAnswer act={act} label={button.label} done={done} undo={undo} standing={standing} />
      )}
    </Stack>
  );
}
