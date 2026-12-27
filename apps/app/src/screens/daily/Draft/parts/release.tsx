/** What asking for a yes does, and whether one is asked at all. Chapter 18a section 8.4, chapter 28 section 2.3. */
import { routeWord } from '@superseo/i18n';
import { FaultNote, ListReading, RefusalNote } from '@superseo/screens/answer';
import { type ReadPages, useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Link, Stack, Text, Timeline, type TimelineItem } from '@superseo/ui';
import { type Draft, problemsOf, type Version, waitingOf } from './draft.ts';

const { useReadPages, useGo } = screenHooks('Draft');

type Standing = DataOf<'main', 'standing.list'>['items'][number];
type Approver = DataOf<'main', 'approval.list'>['approver'];

const rules = {
  any_member: 'draft.after.any_member',
  admins: 'draft.after.admins',
  account_owner: 'draft.after.account_owner',
} as const satisfies Record<Approver['rule'], string>;

/** The kinds whose scope names kinds of text. What the others cover, only the release step can say. */
const ofTexts: readonly Standing['kind'][] = ['post_api', 'reply_api', 'browser_post'];

/** In force where this draft goes, whatever it covers there. */
const isHere = (draft: Draft) => (standing: Standing) => {
  return (
    (standing.product_id === null || standing.product_id === draft.product_id) &&
    standing.venue_id === draft.venue_id &&
    (standing.account_id === null || standing.account_id === draft.account_id) &&
    standing.route === draft.route
  );
};

/** The server compares the whole scope when it is asked. This leaves out what cannot cover the draft. */
const covers = (draft: Draft) => (standing: Standing) => {
  const { scope, kind, campaign_id } = standing;
  const isReply = draft.answers_url !== null;
  return (
    ofTexts.includes(kind) &&
    kind !== (isReply ? 'post_api' : 'reply_api') &&
    (campaign_id === null || campaign_id === draft.campaign_id) &&
    draft.text_kind !== null &&
    (scope.text_kinds ?? []).includes(draft.text_kind)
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
  // Omit product_id so org-wide standing approvals (product_id: null) are returned and filtered here.
  const standing = useReadPages(
    'standing.list',
    { venue_id: draft.venue_id, states: ['active', 'paused'], limit: 50 },
    { events: ['standing.*'] },
  );
  const allRead = useEveryPage(standing);
  return (
    <ListReading
      read={standing}
      empty={
        <Text size="small" anchor="standing">
          {t('draft.after.alone_none')}
        </Text>
      }
    >
      {(items) => {
        if (!allRead)
          return (
            <Text size="small" tone="dim" anchor="standing">
              {t('draft.after.standing_loading')}
            </Text>
          );
        const here = items.filter(isHere(draft));
        const covering = here.filter(covers(draft));
        const active = covering.find(({ state }) => state === 'active');
        const found = active ?? covering[0];
        const why = whyNotAlone(version);
        if (found === undefined) {
          const [other] = here.filter(({ kind, state }) => state === 'active' && !ofTexts.includes(kind));
          if (other === undefined) return <Text size="small">{t('draft.after.alone_none')}</Text>;
          return (
            <Stack gap={4} anchor="standing">
              <Text size="small">{t('draft.after.alone_asked')}</Text>
              <Link size="small" href={go.to('StandingApprovalDetail', { standing: other.id })}>
                {other.sentence}
              </Link>
            </Stack>
          );
        }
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
    </ListReading>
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
  const go = useGo();
  const waiting = waitingOf(draft);
  const isThisVersionWaiting = waiting?.id === version.id && draft.waiting_approval_id !== null;
  // The release step has decided about this very version, so nothing is said of what it would decide.
  const waitingRequest = isThisVersionWaiting
    ? requests.items.find(({ id }) => id === draft.waiting_approval_id)
    : undefined;
  const asked = waitingRequest?.waits ?? null;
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
  const askedSays =
    asked === null ? null : asked.because === 'never_standing' ? t('draft.state.never_standing') : asked.says;
  const waitingUnresolved =
    isThisVersionWaiting && waitingRequest === undefined && (requests.state !== 'ready' || requests.hasMore);
  return (
    <Card title={t('draft.after.title')} anchor="after">
      <Stack gap={16}>
        {requests.state === 'refused' && requests.refusal !== null ? (
          <RefusalNote refusal={requests.refusal} />
        ) : requests.state === 'failed' && requests.fault !== null ? (
          <FaultNote fault={requests.fault} onRetry={requests.retry} />
        ) : null}
        <Timeline label={t('draft.after.title')} items={steps} />
        {asked !== null ? (
          <Stack gap={4} anchor="standing">
            <Text size="small" weight={600}>
              {t('draft.after.alone_held')}
            </Text>
            <Text size="small" tone="dim">
              {askedSays}
            </Text>
            {asked.held_under === null ? null : (
              <Link size="small" href={go.to('StandingApprovalDetail', { standing: asked.held_under.id })}>
                {t('draft.state.see_standing')}
              </Link>
            )}
          </Stack>
        ) : waitingUnresolved ? (
          requests.state === 'loading' || (requests.state === 'ready' && requests.hasMore) ? (
            <Text size="small" tone="dim" anchor="standing">
              {t('draft.state.loading_request')}
            </Text>
          ) : (
            <Text size="small" tone="dim" anchor="standing">
              {t('draft.state.request_failed')}
            </Text>
          )
        ) : isThisVersionWaiting && requests.state === 'ready' ? (
          <Text size="small" tone="dim" anchor="standing">
            {t('draft.state.request_failed')}
          </Text>
        ) : (
          <Alone draft={draft} version={version} />
        )}
      </Stack>
    </Card>
  );
}
