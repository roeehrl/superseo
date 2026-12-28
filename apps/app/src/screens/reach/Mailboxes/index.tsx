/** Mailboxes: `/mailboxes`. Chapter 18a section 11.7. */
import { ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Empty, PageHead, Row, Stack } from '@superseo/ui';
import { useState } from 'react';
import { ChecksCard, LimitsCard, MailboxCardsRow } from './parts/boxes.tsx';
import { DoNotContactSection, PausesTable } from './parts/dnc.tsx';
import {
  AddSuppressionModal,
  ImportSuppressionModal,
  LiftSuppressionModal,
  PauseMailboxModal,
  SettingsMailboxModal,
} from './parts/modals.tsx';
import type { MailboxSummary, SuppressionItem } from './parts/shared.ts';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Mailboxes');

function Mailboxes() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();

  const [search, setSearch] = useState('');
  const [pauseBox, setPauseBox] = useState<MailboxSummary | null>(null);
  const [settingsBox, setSettingsBox] = useState<MailboxSummary | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [liftEntry, setLiftEntry] = useState<SuppressionItem | null>(null);

  const list = useReadPages('outreach.mailbox_list', { limit: 50 }, { events: ['mailbox.*'] });
  const allMailboxesReady = useEveryPage(list);
  const mailboxes = list.items;

  // Prefer showing a self-paused mailbox by default so its pause record and chart limits are visible.
  const defaultBoxId = mailboxes.find((b) => b.state === 'paused_itself')?.id ?? mailboxes[0]?.id ?? null;
  // Do not silently substitute mailboxes[0] when params.mailbox asks for a specific mailbox.
  const selectedId = params.mailbox ?? defaultBoxId;
  const selectedBox = mailboxes.find((b) => b.id === selectedId) ?? null;

  const detail = useRead('outreach.mailbox_get', selectedId === null ? null : { mailbox_id: selectedId }, {
    events: ['mailbox.*', 'sequence.*', 'standing.*'],
  });

  const settingsDetail = useRead(
    'outreach.mailbox_get',
    settingsBox !== null && settingsBox.id !== selectedId ? { mailbox_id: settingsBox.id } : null,
    { events: ['mailbox.*', 'sequence.*', 'standing.*'] },
  );

  const standings = useReadPages('standing.list', { limit: 50 }, { events: ['standing.*'] });
  useEveryPage(standings);

  const listFilter = params.list ?? 'all';
  const kindFilter = listFilter === 'addresses' ? 'address' : listFilter === 'domains' ? 'domain' : undefined;
  const trimSearch = search.trim();

  const suppressions = useReadPages(
    'suppression.list',
    {
      limit: 50,
      ...(kindFilter === undefined ? {} : { kind: kindFilter }),
      ...(trimSearch === '' ? {} : { search: trimSearch }),
    },
    { events: ['lead.suppressed', 'lead.unsuppressed', 'sequence.*', 'mailbox.*'] },
  );

  const sendingCount = mailboxes.filter((b) => b.state === 'sending' || b.state === 'ramping').length;
  const pausedSelfCount = mailboxes.filter((b) => b.state === 'paused_itself').length;

  const title = !allMailboxesReady
    ? t('mailboxes.title.default')
    : mailboxes.length === 0
      ? t('mailboxes.title.none')
      : sendingCount > 0 && pausedSelfCount > 0
        ? t('mailboxes.title.mixed', { sending: sendingCount, paused: pausedSelfCount })
        : pausedSelfCount > 0
          ? t('mailboxes.title.paused', { count: pausedSelfCount })
          : t('mailboxes.title.sending', { count: sendingCount });

  const detailData = detail.state === 'ready' && detail.data.id === selectedId ? detail.data : null;
  const checksBox = selectedBox ?? detailData;
  const activeSettingsDetail =
    settingsBox === null ? detail : settingsBox.id === selectedId ? detail : settingsDetail;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('mailboxes.eyebrow')}
        title={title}
        sub={t('mailboxes.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('mailboxes.sequences')}
              icon="send"
              href={go.to('Sequences', {})}
              anchor="open-sequences"
            />
            <Button
              label={t('mailboxes.connect')}
              icon="plus"
              href={go.to('Connections', {})}
              anchor="connect-mailbox"
            />
          </Row>
        }
      />

      <ListReading
        read={list}
        empty={
          <Empty
            icon="mail"
            action={<Button label={t('mailboxes.connect')} kind="ink" href={go.to('Connections', {})} />}
          >
            {t('mailboxes.empty.body')}
          </Empty>
        }
      >
        {(items) => (
          <Stack gap={24}>
            {checksBox ? <ChecksCard mailbox={checksBox} detailRead={detail} /> : null}
            <MailboxCardsRow
              mailboxes={items}
              selectedId={selectedId}
              detail={detailData}
              standings={standings}
              onSelect={(id) => setParams({ mailbox: id })}
              onPause={setPauseBox}
              onSettings={setSettingsBox}
            />
            {selectedId !== null ? (
              <Reading read={detail}>
                {(data) => (
                  <Stack gap={24}>
                    <LimitsCard detail={data} />
                    <PausesTable pauses={data.pauses} address={data.address} />
                  </Stack>
                )}
              </Reading>
            ) : null}
          </Stack>
        )}
      </ListReading>

      <DoNotContactSection
        suppressions={suppressions}
        listFilter={listFilter}
        onListFilter={(next) => setParams({ list: next })}
        search={search}
        onSearch={setSearch}
        onAdd={() => setAddOpen(true)}
        onImport={() => setImportOpen(true)}
        onLift={setLiftEntry}
      />

      <PauseMailboxModal mailbox={pauseBox} onClose={() => setPauseBox(null)} />
      <SettingsMailboxModal
        mailbox={settingsBox}
        detailRead={activeSettingsDetail}
        onClose={() => setSettingsBox(null)}
      />
      <AddSuppressionModal open={addOpen} onClose={() => setAddOpen(false)} />
      <ImportSuppressionModal open={importOpen} onClose={() => setImportOpen(false)} />
      <LiftSuppressionModal entry={liftEntry} onClose={() => setLiftEntry(null)} />
    </Stack>
  );
}

export default defineScreen('Mailboxes', {
  Component: Mailboxes,
  title: (t) => t('screen.Mailboxes'),
});
