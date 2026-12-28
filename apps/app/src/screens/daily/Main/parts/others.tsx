/** What waits for a person and is no task: a request, a hand-off, an open question and a gate only they can see. */
import type { approvalWaitsBecause } from '@superseo/api-contract/manifest/machines/approval_request';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark, TierMark, UrgencyMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Link, ListRow, Row, Stack, Text } from '@superseo/ui';
import type { Asked } from './ask.tsx';
import { type Handoff, type Other, type OtherOf, separator } from './today.ts';

const { useGo } = screenHooks('Main');

interface Of<What extends Other['what']> {
  readonly other: OtherOf<What>;
  readonly product: Product | undefined;
  readonly last: boolean;
}

function useMeta() {
  const { t } = useWords();
  return (product: Product | undefined, minutes: number | null, ...more: (string | undefined)[]) =>
    [
      product?.name,
      ...more,
      ...(minutes === null || minutes === 0 ? [] : [t('main.task.minutes', { count: minutes })]),
    ]
      .filter((one) => one !== undefined)
      .join(separator);
}

export function Because({ why }: { why: string | null }) {
  const { t } = useWords();
  return isBecause(why) ? <Text size="small">{t(becauses[why])}</Text> : null;
}

function Request({ other, product, last }: Of<'approval'>) {
  const { t, format } = useWords();
  const go = useGo();
  const metaOf = useMeta();
  const { title, approval, route, text_tier, venue, minutes } = other;
  return (
    <ListRow
      anchor={`request-${approval.id}`}
      title={title}
      last={last}
      meta={
        <Row wrap gap={8}>
          <UrgencyMark urgency="needs_you" />
          {route === null ? null : <RouteMark route={route} />}
          {text_tier === null ? null : <TierMark tier={text_tier} />}
          <Text size="small" tone="dim">
            {metaOf(product, minutes, venue?.name)}
          </Text>
        </Row>
      }
    >
      <Stack gap={8}>
        <Because why={approval.waits_because} />
        {approval.second_reader_reason === null ? null : (
          <Text size="small" tone="dim">
            {approval.second_reader_reason}
          </Text>
        )}
        {approval.expires_at === null ? null : (
          <Text size="small" tone="dim">
            {t('main.request.expires', { at: format.dateTime(approval.expires_at) })}
          </Text>
        )}
        <Row wrap gap={8}>
          <Button
            size="small"
            kind="ink"
            label={t('main.act.review')}
            name={t('main.act.review_one', { title })}
            href={go.to('ApprovalDetail', { approval: approval.id })}
            anchor={`review-${approval.id}`}
          />
        </Row>
      </Stack>
    </ListRow>
  );
}

/** Its session is held for 60 minutes. Then it closes, and is tried again until the last time. */
function TakeOver({ other, handoffs, product, last }: Of<'handoff'> & { handoffs: readonly Handoff[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const metaOf = useMeta();
  const { title, handoff, assigned_to, minutes } = other;
  const whole = handoffs.find(({ id }) => id === handoff.id);
  return (
    <ListRow
      anchor={`handoff-${handoff.id}`}
      title={title}
      last={last}
      meta={
        <Row wrap gap={8}>
          <UrgencyMark urgency="needs_you" />
          <Text size="small" tone="dim">
            {metaOf(product, minutes, whole?.account?.label || whole?.account?.handle)}
          </Text>
        </Row>
      }
    >
      <Stack gap={8}>
        <Text size="small">{handoff.detail}</Text>
        <Text size="small" tone="dim">
          {whole !== undefined && whole.try_number >= whole.tries_most
            ? t('main.handoff.last_try', { at: format.time(handoff.lapses_at) })
            : t('main.handoff.lapses', { at: format.time(handoff.lapses_at) })}
        </Text>
        {assigned_to === null ? null : (
          <Text size="small" tone="dim">
            {t('main.handoff.asked', { name: assigned_to.name })}
          </Text>
        )}
        <Row>
          <Button
            size="small"
            kind="ink"
            label={t('main.act.take_over')}
            name={t('main.act.take_over_one', { title })}
            href={go.to('BrowserSession', { session: handoff.session_id })}
            anchor={`take-over-${handoff.id}`}
          />
        </Row>
      </Stack>
    </ListRow>
  );
}

/** It holds no draft: the ones that were written meanwhile went on without the claim, and are named. */
function Question({ other, product, last, ask }: Of<'question'> & { ask: (asked: Asked) => void }) {
  const { t, format } = useWords();
  const go = useGo();
  const metaOf = useMeta();
  const { id, title, claim, answer_by, went_on, drafts, minutes } = other;
  return (
    <ListRow
      anchor={`question-${id}`}
      title={title}
      last={last}
      meta={metaOf(product, minutes, t('main.question.kind'))}
    >
      <Stack gap={8}>
        {claim === null ? null : <Text size="small">{t('main.question.claim', { claim })}</Text>}
        {went_on ? (
          <Text size="small" tone="dim">
            {t('main.question.went_on')}
          </Text>
        ) : answer_by === null ? null : (
          <Text size="small" tone="dim">
            {t('main.question.until', { at: format.dateTime(answer_by) })}
          </Text>
        )}
        {drafts.length === 0 ? null : (
          <Stack gap={2}>
            <Text size="small">{t('main.question.drafts', { count: drafts.length })}</Text>
            {drafts.map((draft) => (
              <Link key={draft.id} size="small" href={go.to('Draft', { draft: draft.id })}>
                {draft.title}
              </Link>
            ))}
          </Stack>
        )}
        <Row wrap gap={8}>
          {product === undefined ? null : (
            <Button
              size="small"
              kind="ink"
              label={t('main.act.answer')}
              name={t('main.act.answer_one', { title })}
              onPress={() => ask({ what: 'answer', question: other, product_id: product.id })}
              anchor={`answer-${id}`}
            />
          )}
          <Button
            size="small"
            kind="ghost"
            label={t('main.act.chat')}
            name={t('main.act.chat_one', { title })}
            href={go.to('Chats', {})}
          />
        </Row>
      </Stack>
    </ListRow>
  );
}

function Gate({ other, product, last }: Of<'gate'>) {
  const { t } = useWords();
  const go = useGo();
  const metaOf = useMeta();
  const { title, gate, minutes } = other;
  return (
    <ListRow
      anchor={`gate-${gate.id}`}
      title={gate.says}
      last={last}
      meta={metaOf(product, minutes, t('main.gate.holds', { title }))}
    >
      <Stack gap={8}>
        <Text size="small">{gate.needs}</Text>
        <Row>
          <Button
            size="small"
            label={t('main.act.gate')}
            name={t('main.act.gate_one', { title: gate.says })}
            href={go.to('Calendar', { ...(product === undefined ? {} : { product: product.key }) })}
            anchor={`look-${gate.id}`}
          />
        </Row>
      </Stack>
    </ListRow>
  );
}

const becauses = {
  no_standing: 'main.because.no_standing',
  standing_paused: 'main.because.standing_paused',
  never_standing: 'main.because.never_standing',
  check: 'main.because.check',
  second_reader: 'main.because.second_reader',
  agent_text: 'main.because.agent_text',
  breakpoint: 'main.because.breakpoint',
  pause: 'main.because.pause',
} as const satisfies Record<(typeof approvalWaitsBecause)[number]['key'], string>;
const isBecause = (why: string | null): why is keyof typeof becauses => why !== null && why in becauses;

export function OtherRow({
  other,
  handoffs,
  products,
  ask,
  last,
}: {
  other: Other;
  handoffs: readonly Handoff[];
  products: readonly Product[];
  ask: (asked: Asked) => void;
  last: boolean;
}) {
  const product = products.find(({ id }) => id === other.product_id);
  switch (other.what) {
    case 'approval':
      return <Request other={other} product={product} last={last} />;
    case 'handoff':
      return <TakeOver other={other} handoffs={handoffs} product={product} last={last} />;
    case 'question':
      return <Question other={other} product={product} last={last} ask={ask} />;
    case 'gate':
      return <Gate other={other} product={product} last={last} />;
  }
}
