/** Organization override, route override, and report-wrong-entry cards. Chapter 18b section 2.8. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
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

type WriteRoute = (typeof writeRouteOptions)[number];
type ListenRoute = (typeof listenRouteOptions)[number];

function parsePositiveInt(raw: string): { value: number | undefined; valid: boolean } {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: undefined, valid: true };
  if (!/^\d+$/.test(trimmed)) return { value: undefined, valid: false };
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(num) || num < 1) return { value: undefined, valid: false };
  return { value: num, valid: true };
}

export function OverrideCard({ venue, settings }: { venue: VenueData; settings: SettingsData | null }) {
  const { t, format } = useWords();
  const initialPerDay =
    venue.override?.pacing?.account_per_day !== undefined
      ? String(venue.override.pacing.account_per_day)
      : '';
  const initialPerWeek =
    venue.override?.pacing?.account_per_week !== undefined
      ? String(venue.override.pacing.account_per_week)
      : '';
  const [perDay, setPerDay] = useState<string>(initialPerDay);
  const [perWeek, setPerWeek] = useState<string>(initialPerWeek);

  const sourcePacing =
    venue.override?.pacing === null || venue.override?.pacing === undefined
      ? null
      : {
          ...(venue.override.pacing.account_per_day !== undefined
            ? { account_per_day: venue.override.pacing.account_per_day }
            : {}),
          ...(venue.override.pacing.account_per_week !== undefined
            ? { account_per_week: venue.override.pacing.account_per_week }
            : {}),
        };

  const overrideForm = useForm('venue.override_set', {
    initial: {
      venue_id: venue.id,
      text_tier: venue.override?.text_tier ?? null,
      pacing: sourcePacing,
      paused: venue.override?.paused !== null && venue.override?.paused !== undefined,
    },
    source: {
      text_tier: venue.override?.text_tier ?? null,
      pacing: sourcePacing,
      paused: venue.override?.paused !== null && venue.override?.paused !== undefined,
    },
    refresh: ['venue.get', 'venue.list', 'settings.get'],
  });

  const routeForm = useForm('settings.route_override_set', {
    initial: {
      venue_id: venue.id,
      ...(venue.override?.routes?.post_route ? { post: venue.override.routes.post_route } : {}),
      ...(venue.override?.routes?.reply_route ? { reply: venue.override.routes.reply_route } : {}),
      ...(venue.override?.routes?.listen_route ? { listen: venue.override.routes.listen_route } : {}),
    },
    source: {
      ...(venue.override?.routes?.post_route ? { post: venue.override.routes.post_route } : {}),
      ...(venue.override?.routes?.reply_route ? { reply: venue.override.routes.reply_route } : {}),
      ...(venue.override?.routes?.listen_route ? { listen: venue.override.routes.listen_route } : {}),
    },
    refresh: ['venue.get', 'venue.list', 'settings.get'],
  });

  const routeClear = useAct('settings.route_override_clear', {
    refresh: ['venue.get', 'venue.list', 'settings.get'],
  });

  const existingRouteOverride = settings?.route_overrides.find((r) => r.venue_id === venue.id) ?? null;
  const hasRouteOverride =
    existingRouteOverride !== null ||
    (venue.override?.routes !== null && venue.override?.routes !== undefined);

  const dayParsed = parsePositiveInt(perDay);
  const weekParsed = parsePositiveInt(perWeek);
  const pacingError = t('venueDetail.override.tighten.pacing_invalid');
  const hasPacingError = !dayParsed.valid || !weekParsed.valid;

  const updatePacing = (nextDay: string, nextWeek: string) => {
    setPerDay(nextDay);
    setPerWeek(nextWeek);
    const d = parsePositiveInt(nextDay);
    const w = parsePositiveInt(nextWeek);
    if (!d.valid || !w.valid) return;
    const pacingObj = {
      ...(d.value !== undefined ? { account_per_day: d.value } : {}),
      ...(w.value !== undefined ? { account_per_week: w.value } : {}),
    };
    overrideForm.field('pacing').onChange(Object.keys(pacingObj).length > 0 ? pacingObj : null);
  };

  const tierField = overrideForm.field('text_tier');
  const pausedField = overrideForm.field('paused');
  const postField = routeForm.field('post');
  const replyField = routeForm.field('reply');
  const listenField = routeForm.field('listen');

  const postRoute = postField.value ?? 'default';
  const replyRoute = replyField.value ?? 'default';
  const listenRoute = listenField.value ?? 'default';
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
          <ChangedNote
            changed={overrideForm.changed}
            labels={{
              text_tier: t('venueDetail.override.tighten.tier'),
              pacing: t('venueDetail.pacing.title'),
              paused: t('venueDetail.override.tighten.paused'),
            }}
          />
          <Row wrap gap={12} align="end">
            <Field label={t('venueDetail.override.tighten.tier')}>
              <Select
                label={t('venueDetail.override.tighten.tier')}
                value={tierField.value ?? 'default'}
                onChange={(next) =>
                  tierField.onChange(next === 'default' ? null : (next as (typeof tierOptions)[number]))
                }
                closeLabel={t('venueDetail.override.close')}
                anchor="override-tier"
                options={[
                  { value: 'default', label: t('venueDetail.override.tighten.tier_default') },
                  ...tierOptions.map((one) => ({ value: one, label: t(tierWords[one]) })),
                ]}
              />
            </Field>
            <Field
              label={t('venueDetail.override.tighten.day')}
              error={dayParsed.valid ? undefined : pacingError}
            >
              <Input
                type="number"
                value={perDay}
                onChange={(next) => updatePacing(next, perWeek)}
                anchor="override-day"
              />
            </Field>
            <Field
              label={t('venueDetail.override.tighten.week')}
              error={weekParsed.valid ? undefined : pacingError}
            >
              <Input
                type="number"
                value={perWeek}
                onChange={(next) => updatePacing(perDay, next)}
                anchor="override-week"
              />
            </Field>
          </Row>
          <Checkbox
            label={t('venueDetail.override.tighten.paused')}
            checked={pausedField.value ?? false}
            onChange={pausedField.onChange}
            anchor="override-paused"
          />
          <ActButton
            form={overrideForm}
            label={t('venueDetail.override.tighten.submit')}
            kind="ink"
            disabled={hasPacingError}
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
          <ChangedNote
            changed={routeForm.changed}
            labels={{
              post: t('venueDetail.override.route.post'),
              reply: t('venueDetail.override.route.reply'),
              listen: t('venueDetail.override.route.listen'),
            }}
          />
          <Row wrap gap={12} align="end">
            <Field label={t('venueDetail.override.route.post')}>
              <Select
                label={t('venueDetail.override.route.post')}
                value={postRoute}
                onChange={(next) => postField.onChange(next === 'default' ? undefined : (next as WriteRoute))}
                closeLabel={t('venueDetail.override.close')}
                anchor="route-override-post"
                options={[
                  { value: 'default', label: t('venueDetail.override.route.keep') },
                  ...writeRouteOptions.map((one) => ({ value: one, label: t(routeWords[one]) })),
                ]}
              />
            </Field>
            <Field label={t('venueDetail.override.route.reply')}>
              <Select
                label={t('venueDetail.override.route.reply')}
                value={replyRoute}
                onChange={(next) =>
                  replyField.onChange(next === 'default' ? undefined : (next as WriteRoute))
                }
                closeLabel={t('venueDetail.override.close')}
                anchor="route-override-reply"
                options={[
                  { value: 'default', label: t('venueDetail.override.route.keep') },
                  ...writeRouteOptions.map((one) => ({ value: one, label: t(routeWords[one]) })),
                ]}
              />
            </Field>
            <Field label={t('venueDetail.override.route.listen')}>
              <Select
                label={t('venueDetail.override.route.listen')}
                value={listenRoute}
                onChange={(next) =>
                  listenField.onChange(next === 'default' ? undefined : (next as ListenRoute))
                }
                closeLabel={t('venueDetail.override.close')}
                anchor="route-override-listen"
                options={[
                  { value: 'default', label: t('venueDetail.override.route.keep') },
                  ...listenRouteOptions.map((one) => ({ value: one, label: t(routeWords[one]) })),
                ]}
              />
            </Field>
          </Row>
          <Row wrap gap={8}>
            <ActButton
              form={routeForm}
              label={t('venueDetail.override.route.submit')}
              kind="danger"
              disabled={!hasRouteChoice}
              anchor="route-override-submit"
              done={t('venueDetail.override.route.done')}
            />
            {hasRouteOverride ? (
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
