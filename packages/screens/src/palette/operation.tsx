/** The operation that is chosen in the command box: its line, the form of its input, and what running it answered. */
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { effectWord, neverReasonWord, releaseWord } from '@superseo/i18n';
import {
  Announce,
  Button,
  Code,
  Col,
  jsonParts,
  Kbd,
  Link,
  Mono,
  Note,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { type RefObject, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { ActAnswer } from '../answer/act.tsx';
import { Reading } from '../answer/read.tsx';
import { nameOfScreen, PrintedCallCode } from '../call/panel.tsx';
import {
  callOf,
  holdsSecret,
  type JsonSchema,
  type OperationDetail,
  type OperationLine,
} from '../call/print.ts';
import { stateOfRelease } from '../call/release.ts';
import type { ActState } from '../data/act.ts';
import { useReadOperation } from '../data/read.ts';
import { useActOperation } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { type AppDefinition, contractOf, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { problemsOf } from '../form/problems.ts';
import { CopyButton } from '../records/copy.tsx';
import { useFrameWords } from '../shell/words.ts';
import { EffectTag } from './effect.tsx';
import { type Known, SchemaForm } from './form.tsx';
import { type MadeResult, madeResult } from './made.ts';
import { filledIn, hasUnread, labelOf, planOf } from './schema.ts';
import { addressWith } from './search.ts';

/** What the keys of the box do to the operation that is chosen. */
export interface ChosenHandle {
  /** Enter. */
  run(): void;
  /** What the form holds now, for ⌘ and Enter. */
  input(): Readonly<Record<string, unknown>>;
}

export interface ChosenOperationProps {
  readonly line: OperationLine;
  /** What the page knows of the fields of an input: the product, the record that is open. */
  readonly known: Readonly<Record<string, string>>;
  readonly choices: Readonly<Record<string, readonly Known[]>>;
  readonly handle: RefObject<ChosenHandle | null>;
  /** It ran, or it led somewhere. */
  readonly onRan: () => void;
  readonly onGo: (address: string) => void;
}

export function ChosenOperation(props: ChosenOperationProps) {
  const { locale } = useFrameWords();
  const { line } = props;
  const read = useReadOperation('mcp.operation_get', { name: line.name }, { events: [] });
  return (
    <Stack>
      <Row wrap>
        <Mono>{line.name}</Mono>
        <EffectTag effect={line.effect} />
      </Row>
      <Text>{line.sentence}</Text>
      <Text size="small" tone="faint">
        {`${effectWord(locale, line.effect)} · ${releaseWord(locale, line.release)}`}
      </Text>
      <Reading read={read}>{(detail) => <Runs {...props} detail={detail as OperationDetail} />}</Reading>
    </Stack>
  );
}

function Runs(props: ChosenOperationProps & { detail: OperationDetail }) {
  const { detail, line, known, handle, onGo } = props;
  const { app, words } = useEngine();
  const { t, locale } = useFrameWords();
  const schema = detail.input_schema as JsonSchema;
  const isElsewhere = detail.never !== null || holdsSecret(schema);
  const screenOfIt = screenOf(app, detail.never?.screen ?? detail.screen);
  const address = screenOfIt === undefined ? null : addressWith(screenOfIt, known);
  const screenTitle = nameOfScreen(locale, screenOfIt !== undefined, detail.never?.screen ?? detail.screen);

  // Above the role it is shown, and off with the role that it needs.
  const why = line.in_role ? null : words('refused.role', { role: words.role(line.role) });

  useImperativeHandle(
    isElsewhere ? handle : null,
    () => ({
      run: () => {
        if (address !== null && why === null) onGo(address);
      },
      input: () => ({}),
    }),
    [address, onGo, why],
  );

  return (
    <Stack>
      {isElsewhere ? (
        <Note
          title={
            detail.never === null ? t('never_reason.secret') : neverReasonWord(locale, detail.never.reason)
          }
          actions={
            address === null ? null : (
              <Button
                label={t('palette.elsewhere_open', { screen: screenTitle })}
                kind="ink"
                disabled={why !== null}
                {...(why === null ? {} : { reason: why })}
                onPress={() => onGo(address)}
              />
            )
          }
        >
          {t('palette.elsewhere')}
        </Note>
      ) : (
        <Runnable {...props} schema={schema} why={why} address={address} />
      )}
      <Col gap={4}>
        <Text size="small" weight={600}>
          {t('palette.who')}
        </Text>
        <Text size="small">{t('call.who_person', { role: words.role(detail.role) })}</Text>
        {detail.screen === '' ? null : (
          <Text size="small">{`${t('palette.shows_on')}: ${nameOfScreen(locale, screenOf(app, detail.screen) !== undefined, detail.screen)}`}</Text>
        )}
      </Col>
    </Stack>
  );
}

function Runnable({
  detail,
  line,
  schema,
  known,
  choices,
  handle,
  why,
  address,
  onRan,
  onGo,
}: ChosenOperationProps & {
  detail: OperationDetail;
  schema: JsonSchema;
  why: string | null;
  address: string | null;
}) {
  const engine = useEngine();
  const { app, words } = engine;
  const { t } = useFrameWords();
  const { name, effect } = line;
  const plan = useMemo(() => planOf(schema), [schema]);
  const [input, setInput] = useState(() => filledIn(schema, known));
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  /** What a READ was run with. Its answer stands in the box. */
  const [asked, setAsked] = useState<Readonly<Record<string, unknown>> | null>(null);
  const act = useActOperation(name, { onDone: onRan });
  const { asks, waitsForPerson } = stateOfRelease(line.release);
  const off = why ?? act.whyNot;

  async function run(): Promise<void> {
    if (off !== null || act.isBusy || hasUnread(input)) return;
    const contract = await contractOf(app, name);
    const checked = isBuiltContract(contract) ? contract.input.safeParse(input) : null;
    const problems = checked === null || checked.success ? {} : problemsOf(checked.error, input, words);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    if (effect === 'READ') {
      setAsked(input);
      onRan();
    } else await act.act(input);
  }

  useImperativeHandle(handle, () => ({ run: () => void run(), input: () => input }));

  // A request is opened where a person decides on it. What a standing approval let go is said here, with its link.
  const { now } = act;
  const made = now.state === 'ok' ? (addressOfResult(app, now.show) ?? address) : null;
  const link = now.state === 'waits' ? now.approval.link : null;
  useEffect(() => {
    if (link === null) return;
    onRan();
    onGo(engine.inside(link) ?? '/approvals');
  }, [link, engine, onRan, onGo]);

  const fields = plan.kind === 'group' ? plan.fields.length : 0;
  const stray = Object.entries(errors).filter(([path]) => path === '');
  const call = callOf({
    server: app.server,
    line: detail,
    input: hasUnread(input) ? {} : input,
    secret: t('call.secret'),
  });
  return (
    <Stack>
      <Text size="small" weight={600}>
        {t('palette.parameters')}
      </Text>
      {fields === 0 ? <Text tone="faint">{t('palette.no_parameters')}</Text> : null}
      <SchemaForm
        plan={plan}
        value={input}
        onChange={(next) => {
          setInput(next);
          setErrors({});
        }}
        errors={errors}
        known={choices}
        page={known}
        onSubmit={() => void run()}
      />
      {stray.map(([path, text]) => (
        <Note key={path} state="foul" title={text} told />
      ))}
      <Text size="small" tone="faint">
        {t(waitsForPerson ? 'palette.asks_person' : asks ? 'palette.asks_first' : 'palette.no_cost')}
      </Text>
      <Row wrap>
        <Button
          label={t('palette.run')}
          kind="ink"
          anchor="palette-run"
          busy={act.isBusy}
          disabled={off !== null}
          {...(off === null ? {} : { reason: off })}
          call={{ operation: name, input: hasUnread(input) ? {} : input }}
          onPress={() => void run()}
        />
        <Kbd>{'↵'}</Kbd>
      </Row>
      {now.state === 'ok' ? (
        <Announce>
          <Note title={t('palette.ran', { operation: name })} state="fair">
            <Stack gap={12}>
              <Made operation={name} data={now.data} />
              {made === null ? null : <Link onPress={() => onGo(made)}>{t('palette.ran_see')}</Link>}
            </Stack>
          </Note>
        </Announce>
      ) : now.state === 'waits' ? null : (
        <ActAnswer act={act} label={t('palette.confirm', { operation: name })} />
      )}
      {asked === null ? null : <ReadAnswer key={JSON.stringify(asked)} operation={name} input={asked} />}
      {call === null ? null : (
        <Col gap={4}>
          <Text size="small" weight={600}>
            {t('palette.agents_call')}
          </Text>
          <PrintedCallCode call={call} label={t('palette.agents_call')} />
        </Col>
      )}
    </Stack>
  );
}

/** The screen that the answer names, with the ids of what was just made. */
function addressOfResult(app: AppDefinition, show: Shown | undefined): string | null {
  const screen = show?.result === undefined ? undefined : screenOf(app, show.result.screen);
  if (screen === undefined) return null;
  try {
    return addressOf(screen, show?.result?.params ?? {});
  } catch {
    return null;
  }
}
type Shown = Extract<ActState<unknown>, { state: 'ok' }>['show'];

/** The result of a change. What the contract shows one time stands for itself: no page and no list has it again. */
function Made({ operation, data }: { operation: string; data: unknown }) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const [result, setResult] = useState<MadeResult | null>(null);
  useEffect(() => {
    let isHere = true;
    void contractOf(app, operation).then((contract) => {
      if (isHere && isBuiltContract(contract)) setResult(madeResult(contract.output, data));
    });
    return () => {
      isHere = false;
    };
  }, [app, operation, data]);
  if (result === null) return null;
  return (
    <Stack gap={12}>
      {result.once.length === 0 ? null : <Text weight={600}>{t('form.shown_once')}</Text>}
      {result.once.map(({ name, text }) => (
        <Code key={name} label={labelOf(name)} secret action={<CopyButton text={text} />}>
          {text}
        </Code>
      ))}
      {result.hasMore ? (
        <Code label={t('palette.answer')} maxHeight={200}>
          {jsonParts(result.rest)}
        </Code>
      ) : null}
    </Stack>
  );
}

function ReadAnswer({ operation, input }: { operation: string; input: Readonly<Record<string, unknown>> }) {
  const { t } = useFrameWords();
  const read = useReadOperation(operation, input, { events: [] });
  return (
    <Col gap={4}>
      <Text size="small" weight={600}>
        {t('palette.answer')}
      </Text>
      <Reading read={read}>
        {(data) => (
          <Code label={t('palette.answer')} maxHeight={320}>
            {jsonParts(data)}
          </Code>
        )}
      </Reading>
    </Col>
  );
}
