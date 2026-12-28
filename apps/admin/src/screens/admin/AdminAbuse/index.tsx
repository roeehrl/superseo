/** Abuse and sending health: `/abuse`. Chapter 18b section 5.3. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Empty, MainAside, PageHead, Row, Segments, Stack, Text } from '@superseo/ui';
import {
  csvOf,
  type Detail,
  daysOf,
  dot,
  type Everyone,
  type Flag,
  flagWords,
  type Health,
  healthEvents,
} from './parts/abuse.ts';
import { AgainstLimits } from './parts/against.tsx';
import { ClosedFlags, Flags } from './parts/flags.tsx';
import { Lines } from './parts/lines.tsx';
import { Mailboxes } from './parts/mailboxes.tsx';
import { Notices } from './parts/notices.tsx';
import { Figures, Organizations } from './parts/organizations.tsx';
import { Before, Outbound } from './parts/outbound.tsx';
import { StopSending, Suspend } from './parts/stops.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('AdminAbuse');

function useTitle(list: Everyone | null, flags: readonly Flag[]): string {
  const { t } = useWords();
  if (list === null) return t('screen.AdminAbuse');
  const { open_flags, suspended } = list.totals;
  const [first] = flags;
  return [
    open_flags === 0
      ? t('adminAbuse.title.none')
      : open_flags === 1 && first !== undefined
        ? t('adminAbuse.title.one', { kind: t(flagWords[first.kind]), name: first.org_name })
        : t('adminAbuse.title.some', { count: open_flags }),
    ...(suspended === 0 ? [] : [t('adminAbuse.title.suspended', { count: suspended })]),
  ].join(' ');
}

function One({ read }: { read: Read<Detail> }) {
  const { t, format } = useWords();
  const go = useGo();
  if (read.state === 'refused' && read.refusal.reason === 'not_found')
    return (
      <Card>
        <Empty
          icon="building"
          anchor="no-organization"
          action={<Button label={t('adminAbuse.one.to_list')} href={go.to('AdminAbuse')} />}
        >
          {t('adminAbuse.one.gone')}
        </Empty>
      </Card>
    );
  return (
    <Reading read={read}>
      {(detail) => (
        <Stack key={detail.org_id}>
          <Row wrap gap={8} align="center">
            <Text size="small" tone="dim">
              {[
                t('adminAbuse.one.span', { from: format.date(detail.from), to: format.date(detail.to) }),
                detail.time_zone,
              ].join(dot)}
            </Text>
            <Button
              label={t('adminAbuse.one.customer', { name: detail.org_name })}
              size="small"
              anchor="to-customer"
              href={go.to('AdminCustomers', { org: detail.org_id })}
            />
            <Button
              label={t('adminAbuse.see_as', { name: detail.org_name })}
              size="small"
              icon="eye"
              anchor="see-as"
              {...go.way('AdminSupport')}
            />
          </Row>
          <AgainstLimits detail={detail} />
        </Stack>
      )}
    </Reading>
  );
}

function AdminAbuse() {
  const { t } = useWords();
  const { platform } = useEngine();
  const [params, setParams] = useParams();
  const { range, org, flag } = params;
  const days = daysOf[range];
  const list = useReadPages(
    'abuse.list',
    { days, limit: 25 },
    {
      events: healthEvents,
      idOf: ({ org_id }: Health) => org_id,
    },
  );
  const flags = list.items.flatMap((health) => health.flags);
  // The organization that the address names, or that of the flag it names. Without one, the first that has a flag, and
  // the only one there is.
  const chosen =
    org ??
    flags.find(({ id }) => id === flag)?.org_id ??
    flags[0]?.org_id ??
    (list.beside?.totals.organizations === 1 ? (list.items[0]?.org_id ?? null) : null);
  const read = useRead('abuse.get', chosen === null ? null : { org_id: chosen, days }, {
    events: healthEvents,
  });
  const detail = chosen === null ? null : (read.data ?? null);
  const title = useTitle(list.beside, flags);
  // A flag of an organization that the address names is there, even where its page of the list was not read yet.
  const open = [
    ...flags,
    ...(read.data?.flags ?? []).filter(
      ({ id, state }) => state === 'open' && !flags.some((one) => one.id === id),
    ),
  ];
  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={[t('adminAbuse.days', { count: days }), t('adminAbuse.eyebrow')].join(dot)}
        title={title}
        sub={t('adminAbuse.sub')}
        actions={
          <Row wrap gap={8} align="end">
            <Segments
              label={t('adminAbuse.range')}
              value={range}
              onChange={(next) => setParams({ range: next })}
              options={(['7d', '28d', '90d'] as const).map((value) => ({
                value,
                label: t('adminAbuse.days', { count: daysOf[value] }),
                anchor: `range-${value}`,
              }))}
            />
            <Button
              label={t('adminAbuse.export')}
              icon="download"
              anchor="export"
              disabled={detail === null}
              reason={detail === null ? t('adminAbuse.export.first') : undefined}
              onPress={() => {
                if (detail !== null)
                  void platform.files.save({
                    name: t('adminAbuse.export.file', {
                      name: detail.org_name,
                      from: detail.from,
                      to: detail.to,
                    }),
                    contentType: 'text/csv',
                    text: csvOf(detail),
                  });
              }}
            />
          </Row>
        }
      />
      {list.beside === null ? null : (
        <>
          <Figures list={list.beside} />
          <Flags flags={open} chosen={flag} detail={detail} />
        </>
      )}
      <Organizations list={list} chosen={chosen} />
      {chosen === null ? null : <One read={read} />}
      <MainAside
        width="wide"
        aside={
          <Stack>
            {list.beside === null ? null : <Lines levels={list.beside.levels} />}
            {detail === null ? null : (
              <Stack key={detail.org_id}>
                <StopSending detail={detail} />
                <Suspend detail={detail} />
              </Stack>
            )}
          </Stack>
        }
      >
        <Stack>
          {detail === null ? null : (
            <Stack key={detail.org_id}>
              <Mailboxes detail={detail} />
              <Outbound detail={detail} />
              <Before detail={detail} />
              <ClosedFlags flags={detail.flags} chosen={flag} />
            </Stack>
          )}
          <Notices />
        </Stack>
      </MainAside>
    </Stack>
  );
}

export default defineScreen('AdminAbuse', {
  Component: AdminAbuse,
  title: (t) => t('screen.AdminAbuse'),
});
