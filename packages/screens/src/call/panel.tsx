/** The panel over the page that prints the call behind a control. It runs nothing. Chapter 18b section 4.7. */
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { effectWord, type Locale, levelWord, neverReasonWord, releaseWord, screenName } from '@superseo/i18n';
import {
  Button,
  Code,
  Col,
  Drawer,
  Facts,
  jsonParts,
  Link,
  Mono,
  Note,
  Row,
  SectionHead,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { type ReactNode, useEffect, useState } from 'react';
import { Reading } from '../answer/read.tsx';
import { useReadOperation } from '../data/read.ts';
import { roleReaches, useRole } from '../data/use-act.ts';
import { matchAddress } from '../define/address.ts';
import { contractOf, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { usePlace } from '../define/place.tsx';
import { EffectTag, ReleaseChip } from '../palette/effect.tsx';
import { addressWith } from '../palette/search.ts';
import { CopyButton } from '../records/copy.tsx';
import { usePerson } from '../session/use-session.ts';
import { useFrameWords } from '../shell/words.ts';
import type { Shown } from './context.tsx';
import {
  answersOf,
  callOf,
  type OperationDetail,
  type PrintedCall,
  releaseNowOf,
  showCallOf,
  textOfCall,
  toolPrefix,
} from './print.ts';
import { stateOfRelease } from './release.ts';

/** The name of a screen of this app, and the name as the registry has it for a page that is no screen. */
export function nameOfScreen(locale: Locale, isKnown: boolean, name: string): string {
  return isKnown ? screenName(locale, name as never) : name;
}

export function CallPanel({ shown, onClose }: { shown: Shown; onClose: () => void }) {
  const { words } = useEngine();
  const { t } = useFrameWords();
  const title = shown.control === null ? t('call.of_screen') : t('call.title', { control: shown.control });
  return (
    <Drawer
      open
      onClose={onClose}
      title={title}
      closeLabel={words('answer.close')}
      width="wide"
      anchor="call"
    >
      {shown.kind === 'address' ? (
        <NoOperation address={shown.address} />
      ) : (
        <OperationCall {...shown} onLeave={onClose} />
      )}
    </Drawer>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack>
      <SectionHead title={title} level={3} />
      {children}
    </Stack>
  );
}

/** The call as code, with the button that copies it. */
export function PrintedCallCode({ call, label }: { call: PrintedCall; label: string }) {
  const text = textOfCall(call);
  return (
    <Code label={label} dark maxHeight={320} action={<CopyButton text={text} />}>
      {[
        { kind: 'name', text: call.tool },
        { kind: 'text', text: '(' },
        ...jsonParts(call.input),
        { kind: 'text', text: ')' },
      ]}
    </Code>
  );
}

function NoOperation({ address }: { address: string | null }) {
  const engine = useEngine();
  const { app } = engine;
  const { t } = useFrameWords();
  const inside = address === null ? null : engine.inside(address);
  const found = inside === null ? null : matchAddress(app.screens, inside);
  const screen =
    found === null ? undefined : app.screens.find((one) => one.addresses.includes(found.pattern));
  const params =
    found === null
      ? {}
      : Object.fromEntries(
          Object.entries(found.raw).flatMap(([name, value]) =>
            typeof value === 'string' ? [[name, value]] : [],
          ),
        );
  return (
    <Stack>
      <Note title={t(address === null ? 'call.unnamed' : 'call.none')} />
      {address === null ? null : (
        <Part title={t('call.none_address')}>
          <Mono>{address}</Mono>
        </Part>
      )}
      {screen === undefined || !screen.agent_may_show ? null : (
        <Part title={t('call.none_show')}>
          <PrintedCallCode call={showCallOf(app.server, screen.name, params)} label={t('call.none_show')} />
        </Part>
      )}
    </Stack>
  );
}

type Leaves = { readonly onLeave: () => void };

function OperationCall({ operation, input, data, onLeave }: Extract<Shown, { kind: 'operation' }> & Leaves) {
  const { app } = useEngine();
  // A line that goes by the state of its record is asked about with the input: which release holds.
  const goesByState = app.operations[operation]?.[1] === 'by_state';
  const takesInput = useTakesInput(goesByState);
  const read = useReadOperation(
    'mcp.operation_get',
    takesInput === null ? null : { name: operation, ...(takesInput ? { input: input ?? {} } : {}) },
    { events: [] },
  );
  return (
    <Reading read={read}>
      {(line) => <CallOf line={line as OperationDetail} input={input} data={data} onLeave={onLeave} />}
    </Reading>
  );
}

/** Whether the server can be asked about one input. Null until the contract was read. */
function useTakesInput(isWanted: boolean): boolean | null {
  const { app } = useEngine();
  const [takes, setTakes] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isWanted) return;
    let isHere = true;
    void contractOf(app, 'mcp.operation_get').then((contract) => {
      if (isHere) setTakes(isBuiltContract(contract) && 'input' in contract.input.shape);
    });
    return () => {
      isHere = false;
    };
  }, [app, isWanted]);
  return isWanted ? takes : false;
}

const outcomes = { READ: 'ok', WRITE: 'ok', DANGER: 'needs_confirm' } as const;

function CallOf({
  line,
  input,
  data,
  onLeave,
}: { line: OperationDetail; input: unknown; data: unknown } & Leaves) {
  const { app, words } = useEngine();
  const { t, locale } = useFrameWords();
  const person = usePerson();
  const { effect, release, never } = line;
  const call = callOf({ server: app.server, line, input, secret: t('call.secret') });
  const now = release === 'by_state' ? releaseNowOf(line) : null;
  const answers = answersOf({ server: app.server, line, inRole: line.in_role, data, now });
  const { asks, waitsForPerson } = stateOfRelease(now ?? release);
  const others = line.workflow_tools.filter((tool) => tool !== call?.tool);
  const role = words.role(line.role);
  const outcome = !line.in_role
    ? 'refused'
    : waitsForPerson
      ? 'pending_approval'
      : asks
        ? 'needs_confirm'
        : outcomes[effect];
  const name = person?.person.name ?? '';
  return (
    <Stack>
      <Part title={t('call.line')}>
        <Row wrap>
          <Mono weight={600}>{line.name}</Mono>
          <EffectTag effect={effect} />
          <ReleaseChip release={release} />
        </Row>
        <Text>{line.sentence}</Text>
        <Facts
          items={[
            { key: 'effect', term: t('call.effect'), value: effectWord(locale, effect) },
            { key: 'release', term: t('call.release'), value: releaseWord(locale, release) },
            {
              key: 'agents',
              term: t('call.agents'),
              value: t(never === null ? 'call.agents_yes' : 'call.agents_never'),
            },
            { key: 'role', term: t('call.role'), value: role },
            { key: 'route', term: t('call.route'), value: <Mono>{`${line.method} ${line.path}`}</Mono> },
          ]}
        />
      </Part>

      {never !== null ? (
        <Part title={t('call.agents_never')}>
          <Text>{neverReasonWord(locale, never.reason)}</Text>
          <Text weight={600}>{t('call.instead')}</Text>
          <Text>
            {t('call.instead_link', {
              screen: nameOfScreen(locale, screenOf(app, never.screen) !== undefined, never.screen),
              tool: `${toolPrefix(app.server)}open_gui`,
            })}
          </Text>
        </Part>
      ) : call === null ? null : (
        <Part title={t('call.call')}>
          <PrintedCallCode call={call} label={t('call.call')} />
          {others.length === 0 ? null : (
            <Text size="small" tone="faint">
              {t('call.workflow', { tools: words.format.list(others) })}
            </Text>
          )}
          {asks ? <Text>{t('call.ask_first')}</Text> : null}
        </Part>
      )}

      <Part title={t('call.answer')}>
        {release !== 'by_state' ? null : now === null ? (
          <Text>{t('call.by_record')}</Text>
        ) : (
          <Text weight={600}>{t('call.by_state', { release: releaseWord(locale, now) })}</Text>
        )}
        {answers.map(({ key, body }) => {
          const said =
            key === 'first'
              ? t('call.answer_first')
              : key === 'confirmed'
                ? t('call.answer_confirmed')
                : key === 'waits'
                  ? t('call.nothing_out')
                  : key === 'released'
                    ? t('call.inside_standing')
                    : null;
          return (
            <Col key={key} gap={4}>
              {said === null ? null : (
                <Text size="small" tone="faint">
                  {said}
                </Text>
              )}
              <Code label={said ?? t('call.answer')} dark maxHeight={280}>
                {jsonParts(body)}
              </Code>
            </Col>
          );
        })}
        {waitsForPerson && never === null ? <Text>{t('call.from_agent')}</Text> : null}
      </Part>

      <Part title={t('call.who')}>
        <Text>{t('call.who_person', { role })}</Text>
        <Text>
          {line.level === null
            ? t('call.agents_never')
            : t('call.who_agent', { level: levelWord(locale, line.level) })}
        </Text>
      </Part>

      {line.screen === '' ? null : (
        <Part title={t('call.shows_on')}>
          <ScreenLink name={line.screen} onLeave={onLeave} />
        </Part>
      )}

      <Part title={t('call.record')}>
        <Table
          label={t('call.record')}
          dense
          keyOf={(row) => row.key}
          columns={[
            { key: 'by', head: t('call.record'), cell: (row) => row.by },
            { key: 'person', head: t('call.record_person'), cell: () => name },
            { key: 'through', head: t('call.record_through'), cell: (row) => row.through },
            { key: 'operation', head: t('call.record_operation'), cell: () => line.name },
            { key: 'outcome', head: t('call.record_outcome'), cell: (row) => row.outcome },
          ]}
          rows={[
            {
              key: 'click',
              by: t('call.record_click'),
              through: t('call.through_app'),
              outcome: t(`call.outcome.${outcome}`),
            },
            {
              key: 'agent',
              by: t('call.record_agent'),
              through: t('call.through_agent'),
              outcome: never === null ? t(`call.outcome.${outcome}`) : t('call.outcome.refused'),
            },
          ]}
        />
        <Text size="small" tone="faint">
          {t(effect === 'READ' ? 'call.record_read' : 'call.record_note')}
        </Text>
        <ScreenLink name={app.server === 'admin' ? 'AdminRecords' : 'AccessLog'} onLeave={onLeave} />
      </Part>

      <Folded title={t('call.one_route')}>
        <Listed
          lines={[
            t('call.one_route.click'),
            t('call.one_route.agent'),
            ...(app.server === 'main' ? [t('call.one_route.platform')] : []),
          ]}
        />
        <Text>{t('call.one_route.note')}</Text>
      </Folded>
      <Folded title={t('call.steps')}>
        <Listed
          numbered
          lines={[
            t('call.steps.caller'),
            t('call.steps.session'),
            t('call.steps.role'),
            t('call.steps.autonomy'),
            t('call.steps.release'),
            t('call.steps.handler'),
            t('call.steps.filter'),
            t('call.steps.audit'),
            t('call.steps.event'),
          ]}
        />
      </Folded>
    </Stack>
  );
}

/** The name of a screen, as a link where this page knows enough to open it and the person may. */
function ScreenLink({ name, onLeave }: { name: string } & Leaves) {
  const { app } = useEngine();
  const { locale } = useFrameWords();
  const { raw } = usePlace();
  const role = useRole();
  const screen = screenOf(app, name);
  const known = Object.fromEntries(
    Object.entries(raw).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value] as const] : [])),
  );
  const address = screen === undefined ? null : addressWith(screen, known);
  const title = nameOfScreen(locale, screen !== undefined, name);
  if (screen === undefined || address === null || !roleReaches(app.server, role, screen.role))
    return <Text>{title}</Text>;
  return (
    <Row>
      <Link href={address} onPress={onLeave}>
        {title}
      </Link>
    </Row>
  );
}

function Listed({ lines, numbered = false }: { lines: readonly string[]; numbered?: boolean }) {
  return (
    <Col gap={4}>
      {lines.map((line, place) => (
        <Row key={line} gap={8} align="start">
          {numbered ? <Mono>{String(place + 1)}</Mono> : null}
          <Text>{line}</Text>
        </Row>
      ))}
    </Col>
  );
}

function Folded({ title, children }: { title: string; children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <Stack>
      <Row>
        <Button
          label={title}
          kind="ghost"
          icon={isOpen ? 'down' : 'right'}
          expanded={isOpen}
          onPress={() => setOpen(!isOpen)}
        />
      </Row>
      {isOpen ? children : null}
    </Stack>
  );
}
