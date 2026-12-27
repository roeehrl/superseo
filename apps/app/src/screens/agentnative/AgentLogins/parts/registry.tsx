/** The three levels and what no agent may do, both counted from the registry and never typed (18b section 8, row 5). */
import { type LoginLevel, loginLevels } from '@superseo/api-contract/manifest/access';
import { type NeverReason, neverReasons } from '@superseo/api-contract/registry';
import { effectWord, levelWord, screenName } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import {
  addressOf,
  type DataOf,
  type ScreenName,
  screenHooks,
  screenOf,
  useEngine,
  useWords,
} from '@superseo/screens/define';
import {
  Card,
  Chip,
  Col,
  Cols,
  Heading,
  Icon,
  Link,
  Mono,
  Progress,
  Row,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useEffect } from 'react';

const { useReadPages, useGo } = screenHooks('AgentLogins');

type LineList = DataOf<'main', 'mcp.operation_list'>;
type Line = LineList['items'][number];
type Lines = ReadPages<LineList>;

/** Every line. The command box asks the same question, so it is read once for both. */
export function useRegistry(): Lines {
  const read = useReadPages('mcp.operation_list', { limit: 200 }, { events: [], idOf: ({ name }) => name });
  const { hasMore, isReadingMore, more } = read;
  useEffect(() => {
    if (hasMore && !isReadingMore) more();
  }, [hasMore, isReadingMore, more]);
  return read;
}

const effects = ['READ', 'WRITE', 'DANGER'] as const satisfies readonly Line['effect'][];
const about = {
  read_only: 'agentLogins.levels.about.read_only',
  operate: 'agentLogins.levels.about.operate',
  administer: 'agentLogins.levels.about.administer',
} as const satisfies Record<LoginLevel, string>;

export function Levels({ lines, mine }: { lines: Lines; mine: LoginLevel | null }) {
  const { t, format, locale } = useWords();
  const total = lines.beside?.total ?? 0;
  /** A level does what the levels under it do. */
  const reaches = (rank: number) =>
    lines.items.filter(({ level }) => loginLevels.some((one) => one.key === level && one.rank <= rank));
  return (
    <Card footer={<Text size="small">{t('agentLogins.levels.lower')}</Text>}>
      <ListReading read={lines} empty={null}>
        {() => (
          <Cols min={280} gap={24}>
            {loginLevels.map(({ key, rank, mainLasts: { hours, renews } }) => {
              const reached = reaches(rank);
              const count = reached.length;
              const said = t('agentLogins.levels.count', { count, total });
              return (
                <Col key={key} gap={12} anchor={`level-${key}`} label={levelWord(locale, key)}>
                  <Row wrap gap={8}>
                    <Heading level={3}>{levelWord(locale, key)}</Heading>
                    {key === mine ? <Chip state="sea">{t('agentLogins.levels.this')}</Chip> : null}
                    <Tag>
                      {t(renews ? 'agentLogins.levels.renewing' : 'agentLogins.levels.not_renewing', {
                        length: format.duration(hours * 3_600_000),
                      })}
                    </Tag>
                  </Row>
                  <Text tone="dim">{t(about[key])}</Text>
                  <Row wrap gap={8}>
                    {effects
                      .filter((effect) => reached.some((line) => line.effect === effect))
                      .map((effect) => (
                        <Tag key={effect}>{effectWord(locale, effect)}</Tag>
                      ))}
                  </Row>
                  <Progress
                    label={levelWord(locale, key)}
                    share={total === 0 ? 0 : count / total}
                    value={said}
                    state={key === mine ? 'sea' : 'plain'}
                  />
                  <Text size="small">{said}</Text>
                </Col>
              );
            })}
          </Cols>
        )}
      </ListReading>
    </Card>
  );
}

/** The kinds of the main registry. The admin app has one more. */
type Kind = Exclude<NeverReason, 'viewas'>;
const kinds = {
  credential: { name: 'agentLogins.never.credential', why: 'agentLogins.never.credential_why' },
  secret: { name: 'agentLogins.never.secret', why: 'agentLogins.never.secret_why' },
  runner: { name: 'agentLogins.never.runner', why: 'agentLogins.never.runner_why' },
  login: { name: 'agentLogins.never.login', why: 'agentLogins.never.login_why' },
  member: { name: 'agentLogins.never.member', why: 'agentLogins.never.member_why' },
  handoff: { name: 'agentLogins.never.handoff', why: 'agentLogins.never.handoff_why' },
  approval: { name: 'agentLogins.never.approval', why: 'agentLogins.never.approval_why' },
  guard: { name: 'agentLogins.never.guard', why: 'agentLogins.never.guard_why' },
  alone: { name: 'agentLogins.never.alone', why: 'agentLogins.never.alone_why' },
  page: { name: 'agentLogins.never.page', why: 'agentLogins.never.page_why' },
} as const satisfies Record<Kind, { name: string; why: string }>;
const isKind = (reason: NeverReason): reason is Kind => reason !== 'viewas';

/** Where a person does it: a page of the app, or words for the two places that are none. */
interface Place {
  readonly label: string;
  readonly href: string | null;
}

/** The screens of these lines, each once. One that needs a record is reached from the list it is in. */
function usePlaces() {
  const { app } = useEngine();
  const { t, locale } = useWords();
  const placeOf = (name: string): Place => {
    let screen = screenOf(app, name);
    while (screen?.params.some(({ required }) => required === true)) {
      screen = screen.parent === null ? undefined : screenOf(app, screen.parent);
    }
    if (screen !== undefined)
      return { label: screenName(locale, screen.name as ScreenName), href: addressOf(screen) };
    // The API itself serves the page that approves a login, and the agent bar is on every page.
    return {
      label: name === 'OAuthApprove' ? t('screen.OAuthApprove') : t('agentLogins.never.in_page'),
      href: null,
    };
  };
  return (lines: readonly Line[]): readonly Place[] => [
    ...new Map(
      lines
        .flatMap(({ never }) => (never === null ? [] : placeOf(never.screen)))
        .map((place) => [place.label, place]),
    ).values(),
  ];
}

export function NeverTable({ lines }: { lines: Lines }) {
  const { t, format } = useWords();
  const go = useGo();
  const placesOf = usePlaces();
  const never = lines.items.filter((line) => line.never !== null);
  const rows = neverReasons.filter(isKind).flatMap((kind) => {
    const own = never.filter((line) => line.never?.reason === kind);
    return own.length === 0 ? [] : [{ kind, lines: own }];
  });
  return (
    <Card
      body="flush"
      footer={
        <Link href={go.to('Operations', { agents: 'never' })}>
          {t('agentLogins.never.all', { count: never.length })}
        </Link>
      }
      note={format.number(never.length)}
    >
      <ListReading read={lines} empty={null}>
        {() => (
          <Table
            label={t('agentLogins.never.title')}
            rows={rows}
            keyOf={({ kind }) => kind}
            anchorOf={({ kind }) => `never-${kind}`}
            minWidth={760}
            columns={[
              {
                key: 'kind',
                head: t('agentLogins.never.kind'),
                share: 1.2,
                text: ({ kind }) => t(kinds[kind].name),
                cell: ({ kind }) => (
                  <Row gap={8}>
                    <Icon name="lock" tone="faint" />
                    <Col grow>
                      <Text weight={600}>{t(kinds[kind].name)}</Text>
                    </Col>
                  </Row>
                ),
              },
              {
                key: 'lines',
                head: t('agentLogins.never.lines'),
                share: 1.4,
                text: ({ lines: own }) => format.list(own.map(({ name }) => name)),
                cell: ({ lines: own }) => (
                  <Col gap={2}>
                    {own.map(({ name }) => (
                      <Mono key={name} size="small">
                        {name}
                      </Mono>
                    ))}
                  </Col>
                ),
              },
              {
                key: 'why',
                head: t('agentLogins.never.why'),
                share: 2,
                cell: ({ kind }) => t(kinds[kind].why),
              },
              {
                key: 'where',
                head: t('agentLogins.never.where'),
                share: 1.3,
                text: ({ lines: own }) => format.list(placesOf(own).map(({ label }) => label)),
                cell: ({ lines: own }) => (
                  <Col gap={4}>
                    {placesOf(own).map(({ label, href }) =>
                      href === null ? (
                        <Text key={label}>{label}</Text>
                      ) : (
                        <Link key={label} href={href}>
                          {label}
                        </Link>
                      ),
                    )}
                  </Col>
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
