/** Data: `/settings/data`. Chapter 18b section 3.5. */
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Cols, PageHead, Row, Segments, Stack } from '@superseo/ui';
import { ExportsSection } from './parts/exports.tsx';
import { EventsSection, FilesSection } from './parts/files-events.tsx';
import { KeptSection } from './parts/kept.tsx';
import { QuerySection } from './parts/query.tsx';
import { TracesSection } from './parts/traces.tsx';
import { WebhooksSection } from './parts/webhooks.tsx';

const { useParams } = screenHooks('Data');

type Part = 'all' | 'query' | 'exports' | 'traces' | 'webhooks' | 'kept';

function DataScreen() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const current: Part = params.part ?? 'all';
  const show = (part: Exclude<Part, 'all'>) => current === 'all' || current === part;

  return (
    <Stack gap={24}>
      <PageHead eyebrow={t('data.eyebrow')} title={t('data.title')} sub={t('data.sub')} />

      <Row wrap>
        <Segments<Part>
          label={t('screen.Data')}
          value={current}
          anchor="data-part-segments"
          onChange={(next) => setParams({ part: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('data.part.all') },
            { value: 'query', label: t('data.part.query') },
            { value: 'exports', label: t('data.part.exports') },
            { value: 'traces', label: t('data.part.traces') },
            { value: 'webhooks', label: t('data.part.webhooks') },
            { value: 'kept', label: t('data.part.kept') },
          ]}
        />
      </Row>

      {show('query') ? <QuerySection /> : null}
      {show('exports') || show('traces') ? (
        <Cols min={340}>
          {show('exports') ? <ExportsSection /> : null}
          {show('traces') ? <TracesSection /> : null}
        </Cols>
      ) : null}
      {show('exports') || show('webhooks') ? (
        <Cols min={340}>
          {show('exports') ? <FilesSection /> : null}
          {show('webhooks') ? <EventsSection /> : null}
        </Cols>
      ) : null}
      {show('webhooks') ? <WebhooksSection /> : null}
      {show('kept') ? <KeptSection /> : null}
    </Stack>
  );
}

export default defineScreen('Data', {
  Component: DataScreen,
  title: (t) => t('screen.Data'),
});
