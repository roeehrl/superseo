/** What asking for a yes does, and whether one is asked at all. Chapter 18a section 8.4, chapter 28 section 2.3. */
import { routeWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Link, Stack, Text, Timeline, type TimelineItem } from '@superseo/ui';
import { type Draft, problemsOf, type Version, waitingOf } from './draft.ts';

const { useRead, useGo } = screenHooks('Draft');

type Standing = DataOf<'main', 'standing.list'>['items'][number];
type Approver = DataOf<'main', 'approval.list'>['approver'];

const rules = {
  any_member: 'draft.after.any_member',
  admins: 'draft.after.admins',
  account_owner: 'draft.after.account_owner',
} as const satisfies Record<Approver['rule'], string>;

/** The server compares the whole scope when it is asked. This leaves out what cannot cover the draft. */
const fits = (draft: Draft) => (standing: Standing) => {
  const { scope } = standing;
  const kinds = scope.text_kinds ?? (standing.text_kind === null ? undefined : [standing.text_kind]);
  return (
    (standing.product_id === null || standing.product_id === draft.product_id) &&
    standing.venue_id === draft.venue_id &&
    (standing.account_id === null || standing.account_id === draft.account_id) &&
    standing.route === draft.route &&
    (standing.campaign_id === null || standing.campaign_id === draft.campaign_id) &&
    (kinds === undefined || (draft.text_kind !== null && kinds.includes(draft.text_kind)))
  );
};

const withoutYes = {
  accepted: 'draft.after.alone_not_accepted',
  agent: 'draft.after.alone_not_agent',
} as const;

const whyNotAlone = (version: Version): keyof typeof withoutYes | null => {
  if (problemsOf(version).some(({ problem }) => problem.accepted !== null)) return 'accepted';
  return version.author_kind === 'person_agent' ? 'agent' : null;
};

function Alone({ draft, version }: { draft: Draft; version: Version }) {
  const { t } = useWords();
  const go = useGo();
  const standing = useRead(
    'standing.list',
    { product_id: draft.product_id, venue_id: draft.venue_id, states: ['active', 'paused'], limit: 50 },
    { events: ['standing.*'] },
  );
  return (
    <Reading read={standing}>
      {({ items }) => {
        const covering = items.filter(fits(draft));
        const active = covering.find(({ state }) => state === 'active');
        const found = active ?? covering[0];
        const why = whyNotAlone(version);
        if (found === undefined) return <Text size="small">{t('draft.after.alone_none')}</Text>;
        return (
          <Stack gap={4} anchor="standing">
            <Text size="small" weight={600}>
              {active === undefined ? t('draft.after.alone_paused') : t('draft.after.alone')}
            </Text>
            {active === undefined ? null : (
              <Text size="small" tone="dim">
                {why === null ? t('draft.after.alone_about') : t(withoutYes[why])}
              </Text>
            )}
            <Link size="small" href={go.to('StandingApprovalDetail', { standing: found.id })}>
              {found.sentence}
            </Link>
          </Stack>
        );
      }}
    </Reading>
  );
}

export function WhenYouAsk({
  draft,
  version,
  requests,
}: {
  draft: Draft;
  version: Version;
  requests: ReadPages<DataOf<'main', 'approval.list'>>;
}) {
  const { t, format, locale } = useWords();
  const waiting = waitingOf(draft);
  const approver = requests.beside?.approver ?? null;
  const names = approver?.members.map(({ name }) => name) ?? [];
  const steps: TimelineItem[] = [
    {
      key: 'bound',
      when: t('draft.after.first'),
      title: t('draft.after.bound'),
      detail:
        waiting === null || waiting.id === version.id
          ? t('draft.after.bound_about')
          : `${t('draft.after.bound_about')} ${t('draft.after.bound_withdraws', { version: waiting.version })}`,
    },
    ...(approver === null
      ? []
      : [
          {
            key: 'yes',
            when: t('draft.after.then'),
            title: t(rules[approver.rule]),
            detail: [
              t('draft.after.channel'),
              ...(names.length === 0
                ? []
                : [t('draft.after.who', { names: format.list(names, 'disjunction') })]),
            ].join(' '),
          },
        ]),
    {
      key: 'goes',
      when: t('draft.after.last'),
      title:
        draft.route === null
          ? t('draft.after.goes_at')
          : t('draft.after.goes', { route: routeWord(locale, draft.route) }),
      ...(draft.route === null ? {} : { detail: t('draft.after.goes_at') }),
    },
  ];
  return (
    <Card title={t('draft.after.title')} anchor="after">
      <Stack gap={16}>
        <Timeline label={t('draft.after.title')} items={steps} />
        <Alone draft={draft} version={version} />
      </Stack>
    </Card>
  );
}
