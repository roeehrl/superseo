/** What changed between two versions, and who wrote each. Chapter 18a section 8.4. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  AgentBadge,
  Avatar,
  Card,
  Chip,
  Compared,
  Del,
  Ins,
  Link,
  List,
  ListRow,
  Row,
  Segments,
  type State,
  Tag,
  Text,
} from '@superseo/ui';
import { compare, countOf, type Draft, isClosed, newestOf, type Version, waitingOf } from './draft.ts';
import type { Fixes } from './flags.tsx';

const { useRead, useParams, useGo } = screenHooks('Draft');

const inOrder = ({ versions }: Draft): readonly Version[] =>
  [...versions].sort((one, other) => one.version - other.version);

function Restore({ draft, version, save }: { draft: Draft; version: Version; save: Fixes['save'] }) {
  const { t } = useWords();
  if (version.id === newestOf(draft)?.id || isClosed(draft) || version.change_set !== null) return null;
  return (
    <ActButton
      act={save}
      input={{
        draft_id: draft.id,
        body: version.body,
        ...(version.fields === null ? {} : { fields: version.fields }),
      }}
      label={t('draft.compare.restore', { version: version.version })}
      size="small"
      anchor={`restore-${version.version}`}
      elsewhere
    />
  );
}

export function Compare({ draft, open, save }: { draft: Draft; open: Version; save: Fixes['save'] }) {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const versions = inOrder(draft);
  const pairs = versions.slice(1).map((to, at) => ({ from: versions[at] as Version, to }));
  const nameOf = ({ from, to }: (typeof pairs)[number]) => `${from.version}-${to.version}`;
  const pair =
    pairs.find((one) => nameOf(one) === params.compare) ??
    pairs.find(({ to }) => to.id === open.id) ??
    pairs[0];
  if (pair === undefined)
    return (
      <Card title={t('draft.compare.title')} body="tight">
        <Text tone="dim">{t('draft.compare.one')}</Text>
      </Card>
    );
  const parts = compare(pair.from.body ?? '', pair.to.body ?? '');
  const isSame = parts.every(({ change }) => change === 'same');
  return (
    <Card
      title={t('draft.compare.title')}
      anchor="compare"
      actions={
        <Row wrap gap={12}>
          <Text size="small">
            <Ins>{t('draft.compare.added')}</Ins>
          </Text>
          <Text size="small">
            <Del>{t('draft.compare.removed')}</Del>
          </Text>
          {pairs.length < 2 ? null : (
            <Segments
              label={t('draft.compare.which')}
              value={nameOf(pair)}
              onChange={(compared) => setParams({ compare: compared })}
              options={pairs.map((one) => ({
                value: nameOf(one),
                label: t('draft.compare.pair', { from: one.from.version, to: one.to.version }),
              }))}
            />
          )}
        </Row>
      }
      footer={
        <Row wrap justify="spread">
          <Text size="small">
            {isSame
              ? t('draft.compare.same')
              : t('draft.compare.sum', {
                  added: countOf(parts, 'added'),
                  removed: countOf(parts, 'removed'),
                })}
          </Text>
          <Restore draft={draft} version={pair.from} save={save} />
        </Row>
      }
    >
      <Compared parts={parts} />
    </Card>
  );
}

const looks = {
  checking: ['plain', 'draft.versions.checking'],
  passed: ['fair', 'draft.versions.passed'],
  flagged: ['foul', 'draft.versions.flagged'],
  not_run: ['watch', 'draft.versions.not_run'],
} as const satisfies Record<Version['check_state'], readonly [State, string]>;

/** What the agents spent on one version, and the way to their work. */
function Work({ version }: { version: Version }) {
  const { t, format } = useWords();
  const go = useGo();
  const run = useRead('run.get', version.run_id === null ? null : { run_id: version.run_id }, {
    events: ['run.done', 'run.failed', 'run.stopped'],
  });
  if (version.run_id === null) return null;
  return (
    <Row wrap gap={12}>
      {run.state === 'ready' ? (
        <Text size="small" tone="faint">
          {t('draft.versions.cost', { cost: format.money(run.data.cost_with_subagents_micros) })}
        </Text>
      ) : null}
      <Link size="small" href={go.to('RunDetail', { run: version.run_id })}>
        {t('draft.versions.work', { version: version.version })}
      </Link>
    </Row>
  );
}

export function Versions({ draft, open }: { draft: Draft; open: Version }) {
  const { t, format } = useWords();
  const go = useGo();
  const [params] = useParams();
  const waiting = waitingOf(draft);
  const versions = [...inOrder(draft)].reverse();
  return (
    <Card
      title={t('draft.versions.title')}
      note={t('draft.versions.count', { count: versions.length })}
      body="flush"
    >
      <List label={t('draft.versions.title')}>
        {versions.map((version, at) => {
          const { version: number, author, author_kind, created_at, note, check_state, facts_used } = version;
          const [state, word] = looks[check_state];
          return (
            <ListRow
              key={version.id}
              top
              anchor={`version-${number}`}
              selected={version.id === open.id}
              last={at === versions.length - 1}
              title={[
                t('draft.text.version', { version: number }),
                ...(author === null ? [] : [author.name]),
              ].join(' · ')}
              lead={
                author === null ? undefined : author_kind === 'platform_agent' ? (
                  <AgentBadge name={author.name} beside />
                ) : (
                  <Avatar name={author.name} beside />
                )
              }
              href={go.to('Draft', {
                draft: draft.id,
                version: at === 0 ? null : String(number),
                compare: params.compare,
                walk: params.walk,
              })}
              trail={
                <Text size="tiny" face="mono" tone="faint">
                  {format.dateTime(created_at)}
                </Text>
              }
              meta={
                <>
                  <Chip state={state}>{t(word)}</Chip>
                  {version.id === waiting?.id ? <Tag>{t('draft.versions.waits')}</Tag> : null}
                </>
              }
            >
              <Text size="small" tone="dim">
                {note ?? t('draft.versions.no_note')}
              </Text>
              {facts_used.length === 0 ? null : (
                <Text size="small" tone="faint">
                  {t('draft.versions.facts', { count: facts_used.length })}
                </Text>
              )}
              <Work version={version} />
            </ListRow>
          );
        })}
      </List>
    </Card>
  );
}
