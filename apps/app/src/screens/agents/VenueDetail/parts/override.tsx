/** Organization override, route override, and report-wrong-entry cards. Chapter 18b section 2.8. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ActorName } from '@superseo/screens/records';
import {
  Card,
  Checkbox,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { routeWords, type SettingsData, tierWords, type VenueData } from './shared.ts';

const { useAct, useForm } = screenHooks('VenueDetail');

const tierOptions = ['brief_only', 'assisted_draft', 'draft_ok'] as const;
const writeRouteOptions = ['api', 'browser', 'by_hand', 'pull_request', 'none'] as const;
const listenRouteOptions = ['api', 'browser', 'by_hand', 'none'] as const;

export function OverrideCard({ venue, settings }: { venue: VenueData; settings: SettingsData | null }) {
  const { t, format } = useWords();
  const [tier, setTier] = useState<string>(venue.override?.text_tier ?? 'default');
  const [perDay, setPerDay] = useState<string>(
    venue.override?.pacing?.account_per_day !== undefined
      ? String(venue.override.pacing.account_per_day)
      : '',
  );
  const [perWeek, setPerWeek] = useState<string>(
    venue.override?.pacing?.account_per_week !== undefined
      ? String(venue.override.pacing.account_per_week)
      : '',
  );
  const [paused, setPaused] = useState<boolean>(
    venue.override?.paused !== null && venue.override?.paused !== undefined,
  );

  const [postRoute, setPostRoute] = useState<string>(venue.override?.routes?.post_route ?? 'default');
  const [replyRoute, setReplyRoute] = useState<string>(venue.override?.routes?.reply_route ?? 'default');
  const [listenRoute, setListenRoute] = useState<string>(venue.override?.routes?.listen_route ?? 'default');

  const overrideSet = useAct('venue.override_set', {
    refresh: ['venue.get', 'venue.list', 'settings.get'],
  });
  const routeSet = useAct('settings.route_override_set', {
    refresh: ['venue.get', 'venue.list', 'settings.get'],
  });
  const routeClear = useAct('settings.route_override_clear', {
    refresh: ['venue.get', 'venue.list', 'settings.get'],
  });

  const existingRouteOverride = settings?.route_overrides.find((r) => r.venue_id === venue.id) ?? null;

  const pacingInput: { account_per_day?: number; account_per_week?: number } = {};
  if (perDay.trim() !== '') pacingInput.account_per_day = Math.max(1, Number.parseInt(perDay, 10) || 1);
  if (perWeek.trim() !== '') pacingInput.account_per_week = Math.max(1, Number.parseInt(perWeek, 10) || 1);

  const hasRouteChoice = postRoute !== 'default' || replyRoute !== 'default' || listenRoute !== 'default';

  return (
    <Card
      level={2}
      title={t('venueDetail.override.title')}
      note={t('venueDetail.override.sub')}
      anchor="override"
    >
      <Stack gap={16}>
        {venue.override === null && existingRouteOverride === null ? (
          <Text size="small" tone="dim">
            {t('venueDetail.override.none')}
          </Text>
        ) : (
          <Stack gap={8}>
            {venue.is_paused ? (
              <Note
                state="watch"
                title={
                  venue.pause_of && venue.pause_of.id !== venue.id
                    ? t('venueDetail.override.pause_of', { name: venue.pause_of.name })
                    : t('venueDetail.override.paused')
                }
              />
            ) : null}
            {venue.override?.review_asked_at ? (
              <Note state="magenta" title={t('venueDetail.override.review_asked')} />
            ) : null}
            {venue.override?.tightened ? (
              <Row wrap gap={8}>
                <Text size="small" tone="dim">
                  {format.dateTime(venue.override.tightened.at)}
                </Text>
                {venue.override.tightened.by ? <ActorName actor={venue.override.tightened.by} /> : null}
              </Row>
            ) : null}
          </Stack>
        )}

        {/* Tighten this place */}
        <Stack gap={12}>
          <Text size="small" weight={600}>
            {t('venueDetail.override.tighten.title')}
          </Text>
          <Row wrap gap={12}>
            <Select
              label={t('venueDetail.override.tighten.tier')}
              value={tier}
              onChange={setTier}
              closeLabel={t('venueDetail.override.close')}
              anchor="override-tier"
              options={[
                { value: 'default', label: t('venueDetail.override.tighten.tier_default') },
                ...tierOptions.map((one) => ({ value: one, label: t(tierWords[one]) })),
              ]}
            />
            <Field label={t('venueDetail.override.tighten.day')}>
              <Input type="number" value={perDay} onChange={setPerDay} anchor="override-day" />
            </Field>
            <Field label={t('venueDetail.override.tighten.week')}>
              <Input type="number" value={perWeek} onChange={setPerWeek} anchor="override-week" />
            </Field>
          </Row>
          <Checkbox
            label={t('venueDetail.override.tighten.paused')}
            checked={paused}
            onChange={setPaused}
            anchor="override-paused"
          />
          <ActButton
            act={overrideSet}
            input={{
              venue_id: venue.id,
              text_tier: tier === 'default' ? null : (tier as (typeof tierOptions)[number]),
              pacing: Object.keys(pacingInput).length > 0 ? pacingInput : null,
              paused,
            }}
            label={t('venueDetail.override.tighten.submit')}
            kind="ink"
            anchor="override-submit"
            done={t('venueDetail.override.tighten.done')}
          />
        </Stack>

        {/* Route override (DANGER, confirm) */}
        <Stack gap={12}>
          <Text size="small" weight={600}>
            {t('venueDetail.override.route.title')}
          </Text>
          <Text size="small" tone="dim">
            {t('venueDetail.override.route.sub')}
          </Text>
          <Row wrap gap={12}>
            <Select
              label={t('venueDetail.override.route.post')}
              value={postRoute}
              onChange={setPostRoute}
              closeLabel={t('venueDetail.override.close')}
              anchor="route-override-post"
              options={[
                { value: 'default', label: t('venueDetail.override.route.keep') },
                ...writeRouteOptions.map((one) => ({ value: one, label: t(routeWords[one]) })),
              ]}
            />
            <Select
              label={t('venueDetail.override.route.reply')}
              value={replyRoute}
              onChange={setReplyRoute}
              closeLabel={t('venueDetail.override.close')}
              anchor="route-override-reply"
              options={[
                { value: 'default', label: t('venueDetail.override.route.keep') },
                ...writeRouteOptions.map((one) => ({ value: one, label: t(routeWords[one]) })),
              ]}
            />
            <Select
              label={t('venueDetail.override.route.listen')}
              value={listenRoute}
              onChange={setListenRoute}
              closeLabel={t('venueDetail.override.close')}
              anchor="route-override-listen"
              options={[
                { value: 'default', label: t('venueDetail.override.route.keep') },
                ...listenRouteOptions.map((one) => ({ value: one, label: t(routeWords[one]) })),
              ]}
            />
          </Row>
          <Row wrap gap={8}>
            <ActButton
              act={routeSet}
              input={{
                venue_id: venue.id,
                ...(postRoute === 'default' ? {} : { post: postRoute as (typeof writeRouteOptions)[number] }),
                ...(replyRoute === 'default'
                  ? {}
                  : { reply: replyRoute as (typeof writeRouteOptions)[number] }),
                ...(listenRoute === 'default'
                  ? {}
                  : { listen: listenRoute as (typeof listenRouteOptions)[number] }),
              }}
              label={t('venueDetail.override.route.submit')}
              kind="danger"
              disabled={!hasRouteChoice}
              anchor="route-override-submit"
              done={t('venueDetail.override.route.done')}
            />
            {existingRouteOverride !== null || venue.override?.routes !== null ? (
              <ActButton
                act={routeClear}
                input={{ venue_id: venue.id }}
                label={t('venueDetail.override.route.clear')}
                kind="ghost"
                anchor="route-override-clear"
                done={t('venueDetail.override.route.clear_done')}
              />
            ) : null}
          </Row>
        </Stack>
      </Stack>
    </Card>
  );
}

export function ReportCard({ venue }: { venue: VenueData }) {
  const { t, format } = useWords();
  const form = useForm('venue.report', {
    initial: { venue_id: venue.id, rule: '' },
    refresh: ['venue.get'],
  });
  const ruleField = form.field('rule');
  const urlField = form.field('url');

  return (
    <Card level={2} title={t('venueDetail.report.title')}>
      <Stack gap={12}>
        <Field label={t('venueDetail.report.rule')} error={ruleField.error}>
          <Textarea value={ruleField.value ?? ''} onChange={ruleField.onChange} anchor="report-rule" />
        </Field>
        <Field label={t('venueDetail.report.url')} error={urlField.error}>
          <Input
            value={urlField.value ?? ''}
            onChange={(next) => urlField.onChange(next === '' ? undefined : next)}
            placeholder={t('venueDetail.report.url_placeholder')}
            anchor="report-url"
          />
        </Field>
        <ActButton
          form={form}
          label={t('venueDetail.report.submit')}
          anchor="report-submit"
          done={t('venueDetail.report.done')}
        />

        {venue.reports.length === 0 ? null : (
          <Stack gap={8}>
            <Text size="small" weight={600}>
              {t('venueDetail.report.open_reports')}
            </Text>
            <List label={t('venueDetail.report.open_reports')}>
              {venue.reports.map((rep) => (
                <ListRow
                  key={rep.id}
                  title={rep.detail}
                  meta={
                    <Text size="small" tone="dim">
                      {format.dateTime(rep.asked.at)}
                    </Text>
                  }
                />
              ))}
            </List>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
