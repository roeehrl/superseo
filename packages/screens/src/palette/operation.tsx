/** The operation that is chosen in the command box: its line, the form of its input, and what running it answered. */
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { effectWord, levelWord, neverReasonWord, releaseWord, screenName } from '@superseo/i18n';
import {
  Announce,
  Button,
  Code,
  Col,
  Facts,
  jsonParts,
  Kbd,
  Link,
  Mono,
  Note,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { type RefObject, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActAnswer } from '../answer/act.tsx';
import { Reading } from '../answer/read.tsx';
import { nameOfScreen, PrintedCallCode } from '../call/panel.tsx';
import {
  callOf,
  holdsSecret,
  type JsonSchema,
  type OperationDetail,
  type OperationLine,
  releaseNowOf,
} from '../call/print.ts';
import { stateOfRelease } from '../call/release.ts';
import type { ActOptions, ActState } from '../data/act.ts';
import { useReadOperation } from '../data/read.ts';
import { useActOperation } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { type AppDefinition, contractOf, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { CopyButton } from '../records/copy.tsx';
import { type StandingNamed, useStandingName } from '../records/standing.ts';
import { useFrameWords } from '../shell/words.ts';
import { EffectTag, ReleaseChip } from './effect.tsx';
import { problemsIn } from './errors.ts';
import { EstimateOf } from './estimate.tsx';
import { type Known, SchemaForm } from './form.tsx';
import { type MadeResult, madeResult } from './made.ts';
import { filledIn, hasUnread, labelOf, planOf } from './schema.ts';
import { addressNear } from './search.ts';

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
        <Mono weight={600}>{line.name}</Mono>
        <EffectTag effect={line.effect} />
        <ReleaseChip release={line.release} />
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
  const near = addressNear(app, detail.never?.screen ?? detail.screen, known);
  const address = near?.address ?? null;
  const shows = addressNear(app, detail.screen, known);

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
                label={t('palette.elsewhere_open', { screen: screenName(locale, near?.name as never) })}
                kind="ink"
                anchor="palette-elsewhere"
                disabled={why !== null}
                {...(why === null ? {} : { reason: why })}
                onPress={() => onGo(address)}
              />
            )
          }
        >
          {/* The page itself calls what has no screen, and nobody does that by hand. */}
          {address === null ? null : t('palette.elsewhere')}
        </Note>
      ) : (
        <Runnable {...props} schema={schema} why={why} address={address} />
      )}
      <Facts
        items={[
          {
            key: 'who',
            term: t('palette.who'),
            value: (
              <Col gap={2}>
                <Text size="small">{t('call.who_person', { role: words.role(detail.role) })}</Text>
                <Text size="small">
                  {detail.level === null
                    ? t('call.agents_never')
                    : t('call.who_agent', { level: levelWord(locale, detail.level) })}
                </Text>
              </Col>
            ),
          },
          ...(detail.screen === ''
            ? []
            : [
                {
                  key: 'shows',
                  term: t('palette.shows_on'),
                  value:
                    shows?.name === detail.screen ? (
                      <Link onPress={() => onGo(shows.address)}>
                        {nameOfScreen(locale, true, detail.screen)}
                      </Link>
                    ) : (
                      nameOfScreen(locale, screenOf(app, detail.screen) !== undefined, detail.screen)
                    ),
                },
              ]),
        ]}
      />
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
  const { t, locale } = useFrameWords();
  const { name, effect } = line;
  const plan = useMemo(() => planOf(schema), [schema]);
  const [input, setInput] = useState(() => filledIn(schema, known));
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [stateInput, setStateInput] = useState<Readonly<Record<string, unknown>> | null>(null);
  useEffect(() => {
    if (line.release !== 'by_state' || hasUnread(input)) {
      setStateInput(null);
      return;
    }
    let isHere = true;
    void Promise.all([contractOf(app, name), contractOf(app, 'mcp.operation_get')]).then(
      ([opContract, getContract]) => {
        if (!isHere) return;
        const acceptsInput = isBuiltContract(getContract) && 'input' in getContract.input.shape;
        const isWhole = isBuiltContract(opContract) && opContract.input.safeParse(input).success;
        setStateInput(acceptsInput && isWhole ? input : null);
      },
    );
    return () => {
      isHere = false;
    };
  }, [app, name, line.release, input]);
  const stateRead = useReadOperation(
    'mcp.operation_get',
    stateInput === null ? null : { name, input: stateInput },
    { events: [] },
  );
  const releaseNow =
    line.release === 'by_state' && stateInput !== null && stateRead.data != null
      ? releaseNowOf(stateRead.data as OperationDetail)
      : null;
  const isMountedRef = useRef(true);
  /** What a READ was run with. Its answer stands in the box. */
  const [asked, setAsked] = useState<{
    readonly input: Readonly<Record<string, unknown>>;
    readonly run: number;
  } | null>(null);
  /** Transient copy of an ok answer so `forgetsAnswer` keeps secrets out of the act store. */
  const [doneData, setDoneData] = useState<{ readonly op: string; readonly data: unknown } | null>(null);
  const act = useActOperation(name, {
    forgets: true,
    forgetsAnswer: true,
    onTaken: onRan,
    onDone: (data: unknown) => {
      if (isMountedRef.current) setDoneData({ op: name, data });
    },
  } as ActOptions<never, never>);
  const closeAct = act.close;
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      closeAct();
    };
  }, [closeAct]);
  const { asks, waitsForPerson } = stateOfRelease(releaseNow ?? line.release);
  const off = why ?? act.whyNot;

  async function run(): Promise<void> {
    if (off !== null || act.isBusy || hasUnread(input)) return;
    const contract = await contractOf(app, name);
    const checked = isBuiltContract(contract) ? contract.input.safeParse(input) : null;
    const problems = checked === null || checked.success ? {} : problemsIn(checked.error, plan, input, words);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    setDoneData(null);
    if (effect === 'READ') {
      setAsked({ input, run: (asked?.run ?? 0) + 1 });
      onRan();
    } else await act.act(input);
  }

  useImperativeHandle(handle, () => ({
    run: () => void run(),
    input: () => (hasUnread(input) ? {} : input),
  }));

  // A request is opened where a person decides on it. What a standing approval let go is said here, with its link.
  const { now } = act;
  const made = now.state === 'ok' ? (addressOfResult(app, now.show) ?? address) : null;
  const under = now.state === 'released' ? now.under.standing_approval_id : null;
  const standing = useReadOperation('standing.get', under === null ? null : { standing_approval_id: under }, {
    events: [],
  }).data as StandingNamed | null;
  const nameOfStanding = useStandingName();
  const link = now.state === 'waits' ? now.approval.link : null;
  useEffect(() => {
    if (link === null) return;
    onGo(engine.inside(link) ?? (app.server === 'admin' ? '/records' : '/approvals'));
  }, [link, engine, app.server, onGo]);

  const fields = plan.kind === 'group' ? plan.fields.length : 0;
  // What is wrong with the whole stands over the button, and not over a field.
  const { '': stray, ...atFields } = errors;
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
        errors={atFields}
        known={choices}
        page={known}
        onSubmit={() => void run()}
      />
      {stray === undefined ? null : <Note state="foul" title={stray} told anchor="palette-error" />}
      <Text size="small" tone="faint">
        {line.release === 'by_state'
          ? releaseNow === null
            ? t('call.by_record')
            : t('call.by_state', { release: releaseWord(locale, releaseNow) })
          : t(waitsForPerson ? 'palette.asks_person' : asks ? 'palette.asks_first' : 'palette.no_cost')}
      </Text>
      {off === null ? <EstimateOf operation={name} input={input} /> : null}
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
              {doneData !== null && doneData.op === name ? (
                <Made operation={name} data={doneData.data} />
              ) : null}
              {made === null ? null : <Link onPress={() => onGo(made)}>{t('palette.ran_see')}</Link>}
            </Stack>
          </Note>
        </Announce>
      ) : now.state === 'waits' ? null : (
        <ActAnswer
          act={act}
          label={t('palette.confirm', { operation: name })}
          standing={() => (standing === null ? undefined : nameOfStanding(standing))}
        />
      )}
      {asked === null ? null : <ReadAnswer key={JSON.stringify(asked.input)} operation={name} {...asked} />}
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

/** Each run asks again: what the page read of the same input may be from this morning. */
function ReadAnswer({
  operation,
  input,
  run,
}: {
  operation: string;
  input: Readonly<Record<string, unknown>>;
  run: number;
}) {
  const { t } = useFrameWords();
  const read = useReadOperation(operation, input, { events: [] });
  const wasThere = useRef(read.state !== 'loading');
  const { retry } = read;
  const again = useRef(retry);
  useEffect(() => {
    again.current = retry;
  });
  // Once for each run.
  useEffect(() => {
    if (wasThere.current) again.current();
    wasThere.current = true;
  }, [run]);
  return (
    <Col gap={4}>
      <Text size="small" weight={600}>
        {t('palette.answer')}
      </Text>
      <Reading read={read}>
        {(data) => (
          <Code label={t('palette.answer')} maxHeight={320} anchor="palette-answer">
            {jsonParts(data)}
          </Code>
        )}
      </Reading>
    </Col>
  );
}
