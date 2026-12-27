/**
 * "The call that made this": on a request or a change that an agent made, in every mode. Chapter 18b section 4.7.
 * It prints the call as it was made, and no body of it: who called and as whom, through what, when, and what came.
 */
import { Button, Drawer, Facts, Mono, Note, Stack, Text, useTheme } from '@superseo/ui';
import { useState } from 'react';
import { Reading } from '../answer/read.tsx';
import { useReadOperation } from '../data/read.ts';
import { useEngine } from '../define/engine.ts';
import { useFrameWords } from '../shell/words.ts';
import { callsAround, type MadeBy, rowOfCall } from './made-by.ts';

interface CallRow {
  readonly at: string;
  readonly tool: string;
  readonly operation: string | null;
  readonly outcome: 'ok' | 'released' | 'pending_approval' | 'needs_confirm' | 'refused' | 'failed';
  readonly person: { readonly name: string } | null;
  readonly client: string;
}
interface StepRow {
  readonly name: string;
  readonly operation: string | null;
  readonly state: string;
  readonly started_at: string;
  readonly finished_at: string | null;
}

export function CallThatMadeThis({ made }: { made: MadeBy }) {
  const { words } = useEngine();
  const { t } = useFrameWords();
  const { width } = useTheme();
  const [isOpen, setOpen] = useState(false);
  // A phone has no "show the call" (18b section 6.0).
  if (width === 'phone') return null;
  return (
    <>
      <Button
        label={t('shell.agent.call_link')}
        kind="ghost"
        size="small"
        icon="code"
        anchor="call-that-made-this"
        onPress={() => setOpen(true)}
      />
      <Drawer
        open={isOpen}
        onClose={() => setOpen(false)}
        title={t('call.made.title')}
        closeLabel={words('answer.close')}
        anchor="call-made"
      >
        {isOpen ? made.kind === 'login' ? <OfLogin made={made} /> : <OfRun made={made} /> : null}
      </Drawer>
    </>
  );
}

function Printed(props: {
  by: string;
  as: string | null;
  tool: string;
  operation: string | null;
  at: string;
  outcome: string;
}) {
  const { words } = useEngine();
  const { t } = useFrameWords();
  const { by, as, tool, operation, at, outcome } = props;
  return (
    <Facts
      items={[
        { key: 'by', term: t('call.made.by'), value: by },
        ...(as === null ? [] : [{ key: 'as', term: t('call.made.as'), value: as }]),
        { key: 'tool', term: t('call.made.tool'), value: <Mono>{tool}</Mono> },
        ...(operation === null
          ? []
          : [{ key: 'operation', term: t('call.record_operation'), value: <Mono>{operation}</Mono> }]),
        { key: 'when', term: t('call.made.when'), value: words.format.dateTime(at) },
        { key: 'outcome', term: t('call.record_outcome'), value: outcome },
      ]}
    />
  );
}

function OfLogin({ made }: { made: Extract<MadeBy, { kind: 'login' }> }) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const list = app.server === 'admin' ? 'audit.call_list' : 'mcp.call_list';
  const read = useReadOperation(list, callsAround(made), { events: [] });
  return (
    <Reading read={read}>
      {(data) => {
        const row = rowOfCall((data as { items: readonly CallRow[] }).items, made.at);
        // A person sees the calls of their own logins, and an admin sees everyone's.
        if (row === null) return <Note title={t('call.made.not_shown')} />;
        return (
          <Printed
            by={made.by}
            as={row.person?.name ?? null}
            tool={row.tool}
            operation={row.operation}
            at={row.at}
            outcome={t(`call.outcome.${row.outcome}`)}
          />
        );
      }}
    </Reading>
  );
}

function OfRun({ made }: { made: Extract<MadeBy, { kind: 'run' }> }) {
  const { t } = useFrameWords();
  const read = useReadOperation('run.step_get', { run_id: made.run_id, seq: made.seq }, { events: [] });
  return (
    <Reading read={read}>
      {(data) => {
        const { name, operation, state, started_at, finished_at } = data as StepRow;
        return (
          <Stack>
            <Printed
              by={made.by}
              as={null}
              tool={name}
              operation={operation}
              at={started_at}
              outcome={t(
                state === 'failed'
                  ? 'call.outcome.failed'
                  : finished_at === null
                    ? 'call.outcome.running'
                    : 'call.outcome.ok',
              )}
            />
            <Text tone="faint">{t('call.made.in_run')}</Text>
          </Stack>
        );
      }}
    </Reading>
  );
}
