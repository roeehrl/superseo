/** VenueDetail: `/rulebook/[venue]`. Chapter 18b section 2.8, Owner Decision 9 & D60. */
import { Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Empty, MainAside, PageHead, Stack } from '@superseo/ui';
import { AutopostCard } from './parts/autopost.tsx';
import { OverrideCard, ReportCard } from './parts/override.tsx';
import {
  AccountsCard,
  NextTasksCard,
  PacingCard,
  PlacementsCard,
  RoutesAndTierCard,
  RulesCard,
  VerifiedCard,
} from './parts/panels.tsx';
import { tierWords } from './parts/shared.ts';

const { useRead, useReadPages, useParams, useGo } = screenHooks('VenueDetail');

function VenueDetail() {
  const { t } = useWords();
  const [params] = useParams();
  const go = useGo();
  const venueId = params.venue;

  const venueRead = useRead('venue.get', { venue_id: venueId }, { events: ['venue.*'] });
  const settingsRead = useRead('settings.get', {}, { events: ['venue.*'] });
  const accountsRead = useReadPages(
    'account.list',
    { venue_id: venueId, limit: 50 },
    { events: ['venue.*'] },
  );
  const tasksRead = useReadPages(
    'task.list',
    { venue_id: venueId, limit: 20 },
    { events: ['task.*', 'venue.*'] },
  );
  const standingsRead = useReadPages(
    'standing.list',
    { venue_id: venueId, limit: 50 },
    { events: ['standing.*', 'venue.*'] },
  );
  useEveryPage(standingsRead);
  const placementsRead = useReadPages(
    'placement.list',
    { venue_id: venueId, limit: 20 },
    { events: ['placement.*'] },
  );

  if (venueRead.state === 'refused' && venueRead.refusal?.reason === 'not_found') {
    return (
      <Stack gap={24}>
        <PageHead title={t('venueDetail.not_found.title')} sub={t('venueDetail.not_found.sub')} />
        <Empty action={<Button label={t('venueDetail.not_found.action')} href={go.to('Rulebook', {})} />}>
          {t('venueDetail.not_found.title')}
        </Empty>
      </Stack>
    );
  }

  const venue = venueRead.state === 'ready' ? venueRead.data : null;
  const title = venue ? `${venue.name}: ${t(tierWords[venue.text_tier])}` : t('screen.VenueDetail');
  const eyebrow = venue ? t('venueDetail.eyebrow', { network: venue.network }) : t('venueDetail.back');

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        actions={<Button label={t('venueDetail.back')} kind="ghost" href={go.to('Rulebook', {})} />}
      />

      <Reading read={venueRead}>
        {(data) => (
          <MainAside
            width="wide"
            aside={
              <Stack gap={16}>
                <VerifiedCard venue={data} />
                <AccountsCard venue={data} read={accountsRead} />
                <NextTasksCard venue={data} read={tasksRead} />
                <ReportCard venue={data} />
              </Stack>
            }
          >
            <Stack gap={16}>
              <RulesCard venue={data} />
              <RoutesAndTierCard venue={data} focusAction={params.action} />
              <PacingCard venue={data} />
              <AutopostCard venue={data} standings={standingsRead.items} />
              <OverrideCard
                key={data.id}
                venue={data}
                settings={settingsRead.state === 'ready' ? settingsRead.data : null}
              />
              <PlacementsCard read={placementsRead} />
            </Stack>
          </MainAside>
        )}
      </Reading>
    </Stack>
  );
}

export default defineScreen('VenueDetail', {
  Component: VenueDetail,
  title: (t) => t('screen.VenueDetail'),
});
