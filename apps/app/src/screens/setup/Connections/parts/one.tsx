/** One connection, opened beside the list: everything that is known of it, and everything that can be done to it. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { ActorName, RecordLink } from '@superseo/screens/records';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Col,
  Drawer,
  Facts,
  Field,
  Input,
  List,
  ListRow,
  Mono,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { ConnectDialog } from './catalog.tsx';
import type { Check } from './check.tsx';
import { CheckNote } from './check.tsx';
import { type ConnectionDetail, isNeedy, nameOf, type Provider } from './connection.ts';
import { capabilityLabel, shortScope } from './labels.ts';
import { Happened, Repair, Said } from './needs.tsx';
import { credentialWords, Health } from './table.tsx';

const { useRead, useAct, useForm, useParams } = screenHooks('Connections');

const refresh = ['connection.list', 'connection.get', 'connection.catalog'] as const;
/** Omit `connection.get` on removal so closing the drawer never fires a stale 404 refetch. */
const removalRefresh = ['connection.list', 'connection.catalog', 'outreach.mailbox_list'] as const;

/** It lives on the page and not in the drawer: the drawer goes with the connection. */
export function useRemoval() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const act = useAct('connection.disconnect', {
    refresh: removalRefresh,
    onDone: (_data, input) => {
      if (params.connection === input.connection_id) setParams({ connection: null });
    },
  });
  const removed: DataOf<'main', 'connection.disconnect'> | null =
    act.now.state === 'ok' ? act.now.data : null;
  const done =
    removed === null
      ? undefined
      : t(removed.ended_at_provider ? 'connections.one.removed' : 'connections.one.removed_by_hand', {
          name: nameOf(removed),
        });
  return { act, done };
}
export type Removal = ReturnType<typeof useRemoval>;

/** Its name, and which of what was granted is read. Nothing that was not granted can be chosen. */
function Settings({ detail }: { detail: ConnectionDetail }) {
  const { t } = useWords();
  const { granted } = detail;
  const read = granted.filter(({ is_read }) => is_read).map(({ ref }) => ref);
  const source = {
    label: detail.label,
    ...(granted.length === 0 ? {} : { read_refs: read.length === granted.length ? [] : read }),
  };
  const form = useForm('connection.update', {
    initial: { connection_id: detail.id, ...source },
    source,
    refresh,
  });
  const label = form.field('label');
  const refs = form.field('read_refs');
  const allRefs = granted.map(({ ref }) => ref);
  const chosen = refs.value ?? [];
  const selected = chosen.length === 0 ? allRefs : chosen;
  return (
    <Card title={t('connections.one.settings')} level={3}>
      <Col gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{ label: t('connections.form.label'), read_refs: t('connections.one.read_refs') }}
        />
        <Field label={t('connections.form.label')} error={label.error}>
          <Input value={label.value ?? ''} onChange={label.onChange} maxLength={200} anchor="label" />
        </Field>
        {granted.length === 0 ? null : (
          <Field
            label={t('connections.one.read_refs')}
            hint={t('connections.one.read_all')}
            error={refs.error}
            group
          >
            {granted.map(({ ref, name, kind }) => (
              <Checkbox
                key={ref}
                label={name}
                detail={kind ?? undefined}
                checked={selected.includes(ref)}
                onChange={(on) => {
                  const next = on
                    ? [...selected.filter((one) => one !== ref), ref]
                    : selected.filter((one) => one !== ref);
                  refs.onChange(next.length === allRefs.length ? [] : next);
                }}
              />
            ))}
          </Field>
        )}
        <ActButton
          form={form}
          label={t('connections.one.save')}
          done={t('connections.one.saved')}
          kind="ink"
          anchor="save-settings"
          disabled={!form.isDirty}
        />
      </Col>
    </Card>
  );
}

const slash = ' · ';

function Known({
  detail,
  outside,
}: {
  detail: ConnectionDetail;
  outside: Parameters<typeof Said>[0]['outside'];
}) {
  const { t, format } = useWords();
  const { access, owner, last_used_by } = detail;
  return (
    <Stack gap={12}>
      {isNeedy(detail) ? null : <Said connection={detail} outside={outside} />}
      <Facts
        items={[
          { key: 'state', term: t('connections.one.state'), value: <Health connection={detail} /> },
          {
            key: 'owner',
            term: t('connections.one.owner'),
            value: owner === null ? t('connections.one.nobody') : <ActorName actor={owner} />,
          },
          ...(detail.external_name === null
            ? []
            : [{ key: 'account', term: t('connections.one.account'), value: detail.external_name }]),
          ...(detail.host === null
            ? []
            : [{ key: 'server', term: t('connections.one.server'), value: detail.host }]),
          {
            key: 'access',
            term: t('connections.column.access'),
            value: (
              <Col gap={2}>
                <Text size="small">{t(credentialWords[access.credential])}</Text>
                {access.credential === 'none' ? null : (
                  <Text size="small" tone="dim">
                    {t(
                      access.can_write ? 'connections.row.superseo_writes' : 'connections.row.superseo_reads',
                    )}
                  </Text>
                )}
                {access.scopes.length === 0 ? null : (
                  <Mono size="tiny" tone="faint">
                    {access.credential === 'app_installation'
                      ? t(
                          detail.provider === 'github'
                            ? 'connections.row.github_permissions'
                            : 'connections.row.app_permissions',
                          { scopes: access.scopes.map(shortScope).join(slash) },
                        )
                      : access.scopes.map(shortScope).join(slash)}
                  </Mono>
                )}
              </Col>
            ),
          },
          {
            key: 'used_for',
            term: t('connections.column.used_for'),
            value:
              detail.used_for.length === 0
                ? t('connections.row.unused')
                : format.list(detail.used_for.map(({ name }) => name)),
          },
          {
            key: 'last_ok',
            term: t('connections.one.last_ok'),
            value:
              detail.last_ok_at === null
                ? t('connections.row.never_used')
                : format.dateTime(detail.last_ok_at),
          },
          {
            key: 'last_used',
            term: t('connections.one.last_used'),
            value: (
              <Row wrap gap={8}>
                <Text size="small">
                  {detail.last_used_at === null
                    ? t('connections.row.never_used')
                    : format.dateTime(detail.last_used_at)}
                </Text>
                {last_used_by === null ? null : (
                  <RecordLink kind="runs" id={last_used_by.run_id}>
                    {t('connections.one.last_used_run')}
                  </RecordLink>
                )}
              </Row>
            ),
          },
        ]}
      />
    </Stack>
  );
}

function Held({ detail }: { detail: ConnectionDetail }) {
  const { t, format } = useWords();
  if (detail.credentials.length === 0) return null;
  return (
    <Card title={t('connections.one.credentials')} level={3} body="flush">
      <List label={t('connections.one.credentials')}>
        {detail.credentials.map(
          ({ slot, label, member, set_by, set_at, expires_at, last_used_at }, index) => {
            const at = format.date(set_at);
            return (
              <ListRow
                key={`${slot} ${label} ${set_at}`}
                title={member === null ? label : `${label}${slash}${member.name}`}
                last={index === detail.credentials.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {[
                      set_by === null
                        ? t('connections.one.credential_set', { at })
                        : t('connections.one.credential_set_by', { at, name: set_by.name }),
                      ...(expires_at === null
                        ? []
                        : [t('connections.one.credential_ends', { at: format.date(expires_at) })]),
                      ...(last_used_at === null
                        ? []
                        : [t('connections.one.credential_used', { at: format.dateTime(last_used_at) })]),
                    ].join(slash)}
                  </Text>
                }
              />
            );
          },
        )}
      </List>
    </Card>
  );
}

function Limits({ detail }: { detail: ConnectionDetail }) {
  const { t } = useWords();
  const { limits, capabilities, gives } = detail;
  if (limits.length === 0 && capabilities.length === 0 && gives.gaps === null) return null;
  return (
    <Col gap={12}>
      {capabilities.length === 0 ? null : (
        <Col gap={4}>
          <Text weight={600}>{t('connections.one.works')}</Text>
          <Row wrap gap={8}>
            {capabilities.map(({ key, works }) => (
              <Chip key={key} state={works ? 'fair' : 'foul'}>
                {`${capabilityLabel(key, (word) => t(word as never))}: ${t(works ? 'connections.one.capability_works' : 'connections.one.capability_refused')}`}
              </Chip>
            ))}
          </Row>
        </Col>
      )}
      {limits.length === 0 ? null : (
        <Col gap={4}>
          <Text weight={600}>{t('connections.one.limits')}</Text>
          {limits.map((limit) => (
            <Text key={limit} size="small" tone="dim">
              {limit}
            </Text>
          ))}
        </Col>
      )}
      {gives.gaps === null ? null : (
        <Col gap={4}>
          <Text weight={600}>{t('connections.one.gaps')}</Text>
          <Text size="small" tone="dim">
            {gives.gaps}
          </Text>
        </Col>
      )}
    </Col>
  );
}

function Opened({
  detail,
  outside,
  provider,
  check,
  removal,
}: {
  detail: ConnectionDetail;
  outside: Parameters<typeof Said>[0]['outside'];
  provider: Provider | undefined;
  check: Check;
  removal: Removal;
}) {
  const { t } = useWords();
  const input = { connection_id: detail.id };
  const pause = useAct('connection.pause', { refresh });
  const resume = useAct('connection.resume', { refresh });
  const whyNot = useWhyNot('connection.connect');
  const [isChanging, setChanging] = useState(false);
  const [isAdding, setAdding] = useState(false);
  const needy = isNeedy(detail);
  const isPaused = detail.state === 'paused';
  const mayConnect = provider !== undefined && provider.unavailable === null;
  return (
    <Stack>
      <Row wrap gap={8}>
        {isPaused || detail.state === 'connecting' ? null : (
          <ActButton
            act={check.act}
            input={input}
            label={t('connections.one.check')}
            icon="refresh"
            anchor="check-one"
            elsewhere
          />
        )}
        {isPaused ? (
          <ActButton
            act={resume}
            input={input}
            label={t('connections.one.resume')}
            elsewhere
            anchor="resume"
          />
        ) : detail.state === 'connecting' ? null : (
          <ActButton act={pause} input={input} label={t('connections.one.pause')} elsewhere anchor="pause" />
        )}
        <ActButton
          act={removal.act}
          input={input}
          label={t('connections.one.remove')}
          kind="danger"
          elsewhere
          anchor="remove"
        />
      </Row>
      <CheckNote check={check} label={t('connections.one.check')} />
      <ActAnswer act={pause} label={t('connections.one.pause')} done={t('connections.one.paused')} />
      <ActAnswer act={resume} label={t('connections.one.resume')} done={t('connections.one.resumed')} />
      {needy ? (
        <Card title={t('connections.kpi.needs')} level={3} edge={detail.state === 'lost' ? 'foul' : 'line'}>
          <Stack>
            <Happened detail={detail} outside={outside} />
            <Repair detail={detail} provider={provider} />
          </Stack>
        </Card>
      ) : null}
      <Known detail={detail} outside={outside} />
      <Held detail={detail} />
      <Limits detail={detail} />
      <Settings detail={detail} />
      {needy || !mayConnect ? null : isChanging ? (
        <Repair detail={detail} provider={provider} />
      ) : (
        <Row wrap gap={8}>
          <Button
            label={t('connections.one.access')}
            disabled={whyNot !== null}
            reason={whyNot ?? undefined}
            anchor="change-access"
            onPress={() => setChanging(true)}
          />
          <Button
            label={t('connections.one.another', { name: provider.name })}
            kind="ghost"
            icon="plus"
            disabled={whyNot !== null}
            reason={whyNot ?? undefined}
            onPress={() => setAdding(true)}
          />
        </Row>
      )}
      {isAdding && provider !== undefined ? (
        <ConnectDialog provider={provider} onClose={() => setAdding(false)} />
      ) : null}
    </Stack>
  );
}

export function OneConnection({
  id,
  providerOf,
  check,
  removal,
  onClose,
}: {
  id: string;
  providerOf: (key: string) => Provider | undefined;
  check: Check;
  removal: Removal;
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const read = useRead('connection.get', { connection_id: id }, { events: ['connection.*'] });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';
  return (
    <Drawer
      open
      title={read.state === 'ready' ? nameOf(read.data) : t('screen.Connections')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-connection"
    >
      {isGone ? (
        <Text>{t('connections.one.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(detail) => (
            <Opened
              detail={detail}
              outside={read.outside}
              provider={providerOf(detail.provider)}
              check={check}
              removal={removal}
            />
          )}
        </Reading>
      )}
    </Drawer>
  );
}
