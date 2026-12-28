/** Organization details (with useForm for lead.update), People CRUD, Do-not-contact, and actions aside on LeadDetail. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Col,
  Empty,
  Facts,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Row,
  Segments,
  Select,
  Stack,
  Tag,
  Text,
  Timeline,
} from '@superseo/ui';
import { useCallback, useEffect, useState } from 'react';
import {
  closedReasons,
  closedReasonWords,
  emailCheckWords,
  eventWords,
  type LeadClosedReason,
  type LeadFull,
  type LeadOutcomeType,
  type LeadPerson,
  type LeadStage,
  outcomeTypes,
  outcomeWords,
  type ReferencePermission,
  referenceOptions,
  referenceWords,
  replyWords,
  stages,
  stageWords,
} from './shared.ts';

const { useRead, useAct, useForm, useGo } = screenHooks('LeadDetail');

export function OrganizationCard({ lead }: { lead: LeadFull }) {
  const { t } = useWords();
  const [editing, setEditing] = useState(false);

  const form = useForm('lead.update', {
    initial: {
      lead_id: lead.id,
      name: lead.name,
      domain: lead.domain,
      country: lead.country,
      city: lead.city,
      city_source_url: lead.city_source_url,
      people_count: lead.people_count,
      people_count_source_url: lead.people_count_source_url,
      next_step: lead.next_step?.text ?? null,
      next_step_due: lead.next_step?.due ?? null,
      reference_permission: lead.reference_permission.given,
    },
    source: {
      name: lead.name,
      domain: lead.domain,
      country: lead.country,
      city: lead.city,
      city_source_url: lead.city_source_url,
      people_count: lead.people_count,
      people_count_source_url: lead.people_count_source_url,
      next_step: lead.next_step?.text ?? null,
      next_step_due: lead.next_step?.due ?? null,
      reference_permission: lead.reference_permission.given,
    },
    refresh: ['lead.get'],
    onDone: () => setEditing(false),
  });

  const refresh = useAct('lead.refresh', { refresh: ['lead.get'] });
  const qualify = useAct('lead.qualify', { refresh: ['lead.get'] });

  const nameField = form.field('name');
  const domainField = form.field('domain');
  const countryField = form.field('country');
  const cityField = form.field('city');
  const citySourceField = form.field('city_source_url');
  const peopleField = form.field('people_count');
  const peopleSourceField = form.field('people_count_source_url');
  const nextStepField = form.field('next_step');
  const nextDueField = form.field('next_step_due');
  const refField = form.field('reference_permission');

  return (
    <Card
      level={2}
      title={t('leadDetail.org.title')}
      note={lead.domain ?? undefined}
      actions={
        <Row wrap gap={8}>
          <Button
            label={t('leadDetail.org.edit')}
            size="small"
            kind="ghost"
            onPress={() => setEditing((open) => !open)}
            anchor="open-edit-org"
          />
          <ActButton
            act={qualify}
            input={{ lead_id: lead.id }}
            label={t('leadDetail.org.qualify')}
            size="small"
            kind="ghost"
            anchor="qualify-lead"
            elsewhere
          />
          <ActButton
            act={refresh}
            input={{ lead_id: lead.id }}
            label={t('leadDetail.org.refresh')}
            size="small"
            icon="refresh"
            anchor="refresh-lead"
            elsewhere
          />
        </Row>
      }
    >
      <Stack gap={12}>
        <ActAnswer
          act={refresh}
          label={t('leadDetail.org.refresh')}
          done={t('leadDetail.org.refresh_done')}
        />
        <ActAnswer
          act={qualify}
          label={t('leadDetail.org.qualify')}
          done={
            qualify.now.state === 'ok'
              ? qualify.now.data.qualified
                ? t('leadDetail.org.qualify_done')
                : t('leadDetail.org.qualify_lacks', {
                    items: qualify.now.data.lacks.map((l) => l.criterion ?? l.what).join(', '),
                  })
              : undefined
          }
        />
        <ChangedNote
          changed={form.changed}
          labels={{
            name: t('leadDetail.org.name'),
            domain: t('leadDetail.org.domain'),
            country: t('leadDetail.org.country'),
            city: t('leadDetail.org.city'),
            city_source_url: t('leadDetail.org.city_source'),
            people_count: t('leadDetail.org.people_count'),
            people_count_source_url: t('leadDetail.org.people_count_source'),
            next_step: t('leadDetail.org.next_step'),
            next_step_due: t('leadDetail.org.next_due'),
            reference_permission: t('leadDetail.org.reference'),
          }}
        />

        {editing ? (
          <Stack gap={8}>
            <Field label={t('leadDetail.org.name')} error={nameField.error}>
              <Input value={nameField.value ?? ''} onChange={nameField.onChange} anchor="edit-org-name" />
            </Field>
            <Field label={t('leadDetail.org.domain')} error={domainField.error}>
              <Input
                value={domainField.value ?? ''}
                onChange={(v) => domainField.onChange(v === '' ? null : v)}
                anchor="edit-org-domain"
              />
            </Field>
            <Field label={t('leadDetail.org.city')} error={cityField.error}>
              <Input
                value={cityField.value ?? ''}
                onChange={(v) => cityField.onChange(v === '' ? null : v)}
                anchor="edit-org-city"
              />
            </Field>
            <Field label={t('leadDetail.org.city_source')} error={citySourceField.error}>
              <Input
                value={citySourceField.value ?? ''}
                onChange={(v) => citySourceField.onChange(v === '' ? null : v)}
                type="url"
                anchor="edit-org-city-source"
              />
            </Field>
            <Field label={t('leadDetail.org.country')} error={countryField.error}>
              <Input
                value={countryField.value ?? ''}
                onChange={(v) => countryField.onChange(v === '' ? null : v)}
                anchor="edit-org-country"
              />
            </Field>
            <Field label={t('leadDetail.org.people_count')} error={peopleField.error}>
              <Input
                value={peopleField.value == null ? '' : String(peopleField.value)}
                onChange={(v) => {
                  const n = Number.parseInt(v.trim(), 10);
                  peopleField.onChange(Number.isNaN(n) || n <= 0 ? null : n);
                }}
                type="number"
                anchor="edit-org-people"
              />
            </Field>
            <Field label={t('leadDetail.org.people_count_source')} error={peopleSourceField.error}>
              <Input
                value={peopleSourceField.value ?? ''}
                onChange={(v) => peopleSourceField.onChange(v === '' ? null : v)}
                type="url"
                anchor="edit-org-people-source"
              />
            </Field>
            <Field label={t('leadDetail.org.next_step')} error={nextStepField.error}>
              <Input
                value={nextStepField.value ?? ''}
                onChange={(v) => nextStepField.onChange(v === '' ? null : v)}
                anchor="edit-org-next-step"
              />
            </Field>
            <Field label={t('leadDetail.org.next_due')} error={nextDueField.error}>
              <Input
                value={nextDueField.value ?? ''}
                onChange={(v) => nextDueField.onChange(v === '' ? null : v)}
                anchor="edit-org-next-due"
              />
            </Field>
            <Field label={t('leadDetail.org.reference')}>
              <Select
                value={refField.value ?? 'none'}
                onChange={(v) => refField.onChange(v as ReferencePermission)}
                options={referenceOptions.map((one) => ({ value: one, label: t(referenceWords[one]) }))}
                closeLabel={t('leadDetail.cancel')}
              />
            </Field>
            <Row gap={8}>
              <ActButton form={form} label={t('leadDetail.org.save_details')} kind="ink" size="small" />
              <Button
                label={t('leadDetail.cancel')}
                size="small"
                kind="ghost"
                onPress={() => {
                  form.reset();
                  setEditing(false);
                }}
              />
            </Row>
          </Stack>
        ) : (
          <Facts
            items={[
              ...(lead.city === null
                ? []
                : [
                    {
                      key: 'city',
                      term: t('leadDetail.org.city'),
                      value: (
                        <Col gap={2}>
                          <Text>{lead.city}</Text>
                          {lead.city_source_url === null ? null : (
                            <Text size="tiny" face="mono" tone="faint">
                              {lead.city_source_url}
                            </Text>
                          )}
                        </Col>
                      ),
                    },
                  ]),
              ...(lead.country === null
                ? []
                : [{ key: 'country', term: t('leadDetail.org.country'), value: lead.country }]),
              ...(lead.people_count === null
                ? []
                : [
                    {
                      key: 'size',
                      term: t('leadDetail.org.people_count'),
                      value: (
                        <Col gap={2}>
                          <Text>{t('leadDetail.org.people_value', { count: lead.people_count })}</Text>
                          {lead.people_count_source_url === null ? null : (
                            <Text size="tiny" face="mono" tone="faint">
                              {lead.people_count_source_url}
                            </Text>
                          )}
                        </Col>
                      ),
                    },
                  ]),
              ...(lead.source.url === null
                ? []
                : [{ key: 'source', term: t('leadDetail.org.source'), value: lead.source.url }]),
              {
                key: 'ref',
                term: t('leadDetail.org.reference'),
                value: t(referenceWords[lead.reference_permission.given]),
              },
            ]}
          />
        )}
      </Stack>
    </Card>
  );
}

export function PeopleCard({ lead }: { lead: LeadFull }) {
  const { t } = useWords();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<LeadPerson | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [email, setEmail] = useState('');
  const [emailSource, setEmailSource] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [knownContact, setKnownContact] = useState(false);

  const isPersonDirty =
    (adding || editing !== null) &&
    (editing === null
      ? name.trim() !== '' || role.trim() !== '' || email.trim() !== '' || emailSource.trim() !== ''
      : name !== editing.name ||
        role !== (editing.role ?? '') ||
        email !== (editing.email ?? '') ||
        emailSource !== (editing.email_source_url ?? '') ||
        isPrimary !== editing.is_primary ||
        knownContact !== (editing.known_contact !== null));
  useHold('dirty', isPersonDirty);

  const addPerson = useAct('lead.person_add', {
    refresh: ['lead.get'],
    onDone: () => {
      setAdding(false);
      setName('');
      setRole('');
      setEmail('');
      setEmailSource('');
      setIsPrimary(false);
      setKnownContact(false);
    },
  });
  const updatePerson = useAct('lead.person_update', {
    refresh: ['lead.get'],
    onDone: () => setEditing(null),
  });
  const removePerson = useAct('lead.person_remove', { refresh: ['lead.get'] });

  const openEdit = (person: LeadPerson) => {
    setEditing(person);
    setAdding(false);
    setName(person.name);
    setRole(person.role ?? '');
    setEmail(person.email ?? '');
    setEmailSource(person.email_source_url ?? '');
    setIsPrimary(person.is_primary);
    setKnownContact(person.known_contact !== null);
  };

  return (
    <Card
      level={2}
      title={t('leadDetail.people.title')}
      note={t('leadDetail.people.sub')}
      body="flush"
      actions={
        <Button
          label={t('leadDetail.people.add')}
          size="small"
          icon="plus"
          anchor="open-add-person"
          onPress={() => {
            setAdding(true);
            setEditing(null);
            setName('');
            setRole('');
            setEmail('');
            setEmailSource('');
            setIsPrimary(lead.people.length === 0);
            setKnownContact(false);
          }}
        />
      }
    >
      <Stack gap={8}>
        <ActAnswer act={addPerson} label={t('leadDetail.people.add')} done={t('leadDetail.people.added')} />
        <ActAnswer
          act={updatePerson}
          label={t('leadDetail.people.save')}
          done={t('leadDetail.people.updated')}
        />
        <ActAnswer
          act={removePerson}
          label={t('leadDetail.people.remove')}
          done={t('leadDetail.people.removed')}
        />

        {adding || editing !== null ? (
          <Stack gap={8}>
            <Field label={t('leadDetail.people.name')}>
              <Input value={name} onChange={setName} anchor="person-name" />
            </Field>
            <Field label={t('leadDetail.people.role')}>
              <Input value={role} onChange={setRole} anchor="person-role" />
            </Field>
            <Field label={t('leadDetail.people.email')}>
              <Input value={email} onChange={setEmail} type="email" anchor="person-email" />
            </Field>
            <Field
              label={t('leadDetail.people.email_source')}
              hint={t('leadDetail.people.email_source_hint')}
            >
              <Input value={emailSource} onChange={setEmailSource} type="url" anchor="person-email-source" />
            </Field>
            <Checkbox
              checked={isPrimary}
              onChange={setIsPrimary}
              label={t('leadDetail.people.make_primary')}
              anchor="person-make-primary"
            />
            <Checkbox
              checked={knownContact}
              onChange={setKnownContact}
              label={t('leadDetail.people.known')}
              anchor="person-known-contact"
            />
            <Row gap={8}>
              {editing !== null ? (
                <ActButton
                  act={updatePerson}
                  input={{
                    person_id: editing.id,
                    name: name.trim(),
                    role: role.trim() === '' ? null : role.trim(),
                    email: email.trim() === '' ? null : email.trim(),
                    email_source_url: emailSource.trim() === '' ? null : emailSource.trim(),
                    is_primary: isPrimary,
                    ...(knownContact ? { known_contact: true } : {}),
                  }}
                  label={t('leadDetail.people.save')}
                  kind="ink"
                  size="small"
                  anchor="person-save-submit"
                />
              ) : (
                <ActButton
                  act={addPerson}
                  input={{
                    lead_id: lead.id,
                    name: name.trim(),
                    role: role.trim() === '' ? null : role.trim(),
                    email: email.trim() === '' ? null : email.trim(),
                    email_source_url: emailSource.trim() === '' ? null : emailSource.trim(),
                    is_primary: isPrimary,
                    ...(knownContact ? { known_contact: true } : {}),
                  }}
                  label={t('leadDetail.people.add')}
                  kind="ink"
                  size="small"
                  anchor="person-add-submit"
                />
              )}
              <Button
                label={t('leadDetail.cancel')}
                size="small"
                kind="ghost"
                onPress={() => {
                  setAdding(false);
                  setEditing(null);
                }}
              />
            </Row>
          </Stack>
        ) : null}

        {lead.people.length === 0 ? (
          <Empty icon="people">{t('leadDetail.people.empty')}</Empty>
        ) : (
          <List label={t('leadDetail.people.title')}>
            {lead.people.map((person, idx) => (
              <ListRow
                key={person.id}
                anchor={`person-${person.id}`}
                title={person.name}
                top
                last={idx === lead.people.length - 1}
                meta={
                  <Row wrap gap={6}>
                    {person.is_primary ? <Tag>{t('leadDetail.people.primary')}</Tag> : null}
                    {person.do_not_contact ? <Chip state="foul">{t('leadDetail.people.dnc')}</Chip> : null}
                    <Chip>{t(emailCheckWords[person.email_check])}</Chip>
                  </Row>
                }
                trail={
                  <Row gap={4}>
                    <Button
                      label={t('leadDetail.people.edit')}
                      name={t('leadDetail.people.edit_name', { name: person.name })}
                      size="small"
                      kind="ghost"
                      onPress={() => openEdit(person)}
                    />
                    <ActButton
                      act={removePerson}
                      input={{ person_id: person.id }}
                      label={t('leadDetail.people.remove')}
                      name={t('leadDetail.people.remove_name', { name: person.name })}
                      size="small"
                      kind="ghost"
                      elsewhere
                    />
                  </Row>
                }
              >
                <Col gap={2}>
                  {person.role === null ? null : (
                    <Text size="small" tone="dim">
                      {person.role}
                    </Text>
                  )}
                  {person.email === null ? null : (
                    <Text size="small" face="mono">
                      {person.email}
                    </Text>
                  )}
                  {person.email_source_url === null ? null : (
                    <Text size="tiny" tone="faint">
                      {t('leadDetail.people.address_source', { url: person.email_source_url })}
                    </Text>
                  )}
                </Col>
              </ListRow>
            ))}
          </List>
        )}
      </Stack>
    </Card>
  );
}

function SuppressionMatch({
  address,
  onSuppressed,
}: {
  address: string;
  onSuppressed: (address: string, suppressed: boolean) => void;
}) {
  const { t, format } = useWords();
  const check = useRead('suppression.check', { address }, { events: ['lead.*'] });
  const isReady = check.state === 'ready';
  const suppressed = check.state === 'ready' && check.data.is_suppressed;
  useEffect(() => {
    if (isReady) onSuppressed(address, suppressed);
  }, [isReady, address, suppressed, onSuppressed]);
  return (
    <Reading read={check}>
      {(data) =>
        data.is_suppressed && data.entries.length > 0 ? (
          <Stack gap={6} anchor={`suppression-match-${address}`}>
            {data.entries.map((entry) => (
              <Note
                key={entry.id}
                state="foul"
                title={t('leadDetail.dnc.matched_title', { value: entry.value })}
              >
                <Text size="small">
                  {t('leadDetail.dnc.matched_detail', {
                    reason: entry.reason || t('leadDetail.dnc.no_reason'),
                    source: entry.source.replaceAll('_', ' '),
                    date: format.day(entry.added.at),
                  })}
                </Text>
              </Note>
            ))}
          </Stack>
        ) : null
      }
    </Reading>
  );
}

export function DoNotContactCard({ lead }: { lead: LeadFull }) {
  const { t } = useWords();
  const go = useGo();
  const primary = lead.people[0] ?? null;
  const candidateAddresses = [
    ...new Set(
      [lead.domain, ...lead.people.map((person) => person.email)].filter(
        (addr): addr is string => addr !== null && addr !== undefined && addr.trim() !== '',
      ),
    ),
  ];
  const [suppressedMap, setSuppressedMap] = useState<Record<string, boolean>>({});
  const handleSuppressed = useCallback((addr: string, suppressed: boolean) => {
    setSuppressedMap((prev) => (prev[addr] === suppressed ? prev : { ...prev, [addr]: suppressed }));
  }, []);

  const [kind, setKind] = useState<'address' | 'domain'>(primary?.email ? 'address' : 'domain');
  const [value, setValue] = useState(primary?.email ?? lead.domain ?? '');
  const [reason, setReason] = useState('');

  useHold('dirty', reason.trim() !== '');

  const addDnc = useAct('suppression.add', {
    refresh: ['suppression.check', 'lead.get'],
    onDone: () => setReason(''),
  });

  const isSuppressed = lead.do_not_contact || candidateAddresses.some((addr) => suppressedMap[addr] === true);

  return (
    <Card
      level={2}
      title={t('leadDetail.dnc.title')}
      actions={
        <Chip state={isSuppressed ? 'foul' : 'plain'}>
          {isSuppressed ? t('leadDetail.dnc.status_on') : t('leadDetail.dnc.status_off')}
        </Chip>
      }
      footer={
        <Row wrap gap={8}>
          <Text size="small" tone="dim">
            {t('leadDetail.dnc.footer')}
          </Text>
          <Button
            label={t('leadDetail.dnc.open_mailboxes')}
            size="small"
            kind="ghost"
            href={go.to('Mailboxes', {})}
          />
        </Row>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('leadDetail.dnc.desc')}
        </Text>
        {candidateAddresses.map((addr) => (
          <SuppressionMatch key={addr} address={addr} onSuppressed={handleSuppressed} />
        ))}
        <Field label={t('leadDetail.dnc.kind')} group>
          <Segments<'address' | 'domain'>
            label={t('leadDetail.dnc.kind')}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setValue(next === 'domain' ? (lead.domain ?? '') : (primary?.email ?? ''));
            }}
            options={[
              { value: 'address', label: t('leadDetail.dnc.kind.address') },
              { value: 'domain', label: t('leadDetail.dnc.kind.domain') },
            ]}
          />
        </Field>
        <Field label={t('leadDetail.dnc.value')}>
          <Input value={value} onChange={setValue} anchor="dnc-value" />
        </Field>
        <Field label={t('leadDetail.dnc.reason')}>
          <Input
            value={reason}
            onChange={setReason}
            placeholder={t('leadDetail.dnc.reason_placeholder')}
            anchor="dnc-reason"
          />
        </Field>
        <ActButton
          act={addDnc}
          input={{ kind, value: value.trim(), reason: reason.trim() }}
          label={t('leadDetail.dnc.add')}
          kind="danger"
          size="small"
          anchor="dnc-add-submit"
        />
        <ActAnswer act={addDnc} label={t('leadDetail.dnc.add')} done={t('leadDetail.dnc.added')} />
      </Stack>
    </Card>
  );
}

export function StageActionsAndTimeline({ lead }: { lead: LeadFull }) {
  const { t, format } = useWords();
  const go = useGo();
  const [stage, setStage] = useState<LeadStage>(lead.stage);
  const [closeReason, setCloseReason] = useState<LeadClosedReason>('declined');
  const [outcomeType, setOutcomeType] = useState<LeadOutcomeType>('demo_booked');
  const [outcomeDate, setOutcomeDate] = useState('');
  const [outcomeNote, setOutcomeNote] = useState('');
  const [snoozeUntil, setSnoozeUntil] = useState('');
  const [otherLeadId, setOtherLeadId] = useState('');

  const trimmedOtherId = otherLeadId.trim();
  const isSelfMerge = trimmedOtherId !== '' && trimmedOtherId === lead.id;
  const canMerge = trimmedOtherId !== '' && !isSelfMerge;

  useHold(
    'dirty',
    stage !== lead.stage ||
      outcomeDate.trim() !== '' ||
      outcomeNote.trim() !== '' ||
      snoozeUntil.trim() !== '' ||
      trimmedOtherId !== '',
  );

  const setStageAct = useAct('lead.stage_set', { refresh: ['lead.get'] });
  const closeAct = useAct('lead.close', { refresh: ['lead.get'] });
  const reopenAct = useAct('lead.reopen', { refresh: ['lead.get'] });
  const snoozeAct = useAct('lead.snooze', { refresh: ['lead.get'] });
  const outcomeAct = useAct('lead.outcome_record', {
    refresh: ['lead.get'],
    onDone: () => setOutcomeNote(''),
  });
  const mergeAct = useAct('lead.merge', {
    refresh: ['lead.get'],
    onDone: () => setOtherLeadId(''),
  });
  const deleteAct = useAct('lead.delete', {
    onDone: () => go('Leads', {}),
  });

  return (
    <Stack gap={16}>
      <Card level={2} title={t('leadDetail.actions.title')}>
        <Stack gap={12}>
          <Field label={t('leadDetail.actions.stage')}>
            <Select
              value={stage}
              onChange={(v) => setStage(v as LeadStage)}
              options={stages.map((one) => ({ value: one, label: t(stageWords[one]) }))}
              closeLabel={t('leadDetail.cancel')}
            />
          </Field>
          {stage === 'closed' ? (
            <Field label={t('leadDetail.actions.close_reason')}>
              <Select
                value={closeReason}
                onChange={(v) => setCloseReason(v as LeadClosedReason)}
                options={closedReasons.map((one) => ({ value: one, label: t(closedReasonWords[one]) }))}
                closeLabel={t('leadDetail.cancel')}
              />
            </Field>
          ) : null}
          <Row wrap gap={8}>
            <ActButton
              act={setStageAct}
              input={{
                lead_id: lead.id,
                stage,
                ...(stage === 'closed' ? { closed_reason: closeReason } : {}),
                note: '',
              }}
              label={t('leadDetail.actions.stage_apply')}
              size="small"
              anchor="stage-apply"
            />
            {lead.stage === 'closed' ? (
              <ActButton
                act={reopenAct}
                input={{ lead_id: lead.id, note: '' }}
                label={t('leadDetail.actions.reopen')}
                size="small"
                anchor="lead-reopen"
              />
            ) : (
              <ActButton
                act={closeAct}
                input={{ lead_id: lead.id, reason: closeReason, note: '' }}
                label={t('leadDetail.actions.close')}
                size="small"
                anchor="lead-close"
              />
            )}
          </Row>
          <ActAnswer
            act={setStageAct}
            label={t('leadDetail.actions.stage_apply')}
            done={t('leadDetail.actions.stage_done')}
          />
          <ActAnswer
            act={closeAct}
            label={t('leadDetail.actions.close')}
            done={t('leadDetail.actions.close_done')}
          />
          <ActAnswer
            act={reopenAct}
            label={t('leadDetail.actions.reopen')}
            done={t('leadDetail.actions.reopen_done')}
          />

          <Field label={t('leadDetail.actions.snooze_until')}>
            <Input value={snoozeUntil} onChange={setSnoozeUntil} anchor="lead-snooze-until" />
          </Field>
          <ActButton
            act={snoozeAct}
            input={{
              lead_id: lead.id,
              ...(snoozeUntil.trim() === '' ? {} : { until: snoozeUntil.trim() }),
              note: '',
            }}
            label={t('leadDetail.actions.snooze')}
            size="small"
            anchor="lead-snooze"
          />
          <ActAnswer
            act={snoozeAct}
            label={t('leadDetail.actions.snooze')}
            done={t('leadDetail.actions.snooze_done')}
          />

          <Field label={t('leadDetail.actions.outcome_type')}>
            <Select
              value={outcomeType}
              onChange={(v) => setOutcomeType(v as LeadOutcomeType)}
              options={outcomeTypes.map((one) => ({ value: one, label: t(outcomeWords[one]) }))}
              closeLabel={t('leadDetail.cancel')}
            />
          </Field>
          <Field label={t('leadDetail.actions.outcome_date')}>
            <Input value={outcomeDate} onChange={setOutcomeDate} anchor="outcome-date" />
          </Field>
          <Field label={t('leadDetail.actions.outcome_note')}>
            <Input value={outcomeNote} onChange={setOutcomeNote} anchor="outcome-note" />
          </Field>
          <ActButton
            act={outcomeAct}
            input={{
              lead_id: lead.id,
              type: outcomeType,
              ...(outcomeDate.trim() === '' ? {} : { on: outcomeDate.trim() }),
              note: outcomeNote.trim(),
            }}
            label={t('leadDetail.actions.outcome_submit')}
            kind="ink"
            size="small"
            anchor="outcome-submit"
          />
          <ActAnswer
            act={outcomeAct}
            label={t('leadDetail.actions.outcome_submit')}
            done={t('leadDetail.actions.outcome_done')}
          />

          <Field
            label={t('leadDetail.actions.merge_other')}
            error={isSelfMerge ? t('leadDetail.actions.merge_self') : undefined}
          >
            <Input
              value={otherLeadId}
              onChange={setOtherLeadId}
              placeholder={t('leadDetail.actions.merge_placeholder')}
              anchor="merge-other-id"
            />
          </Field>
          <Row wrap gap={8}>
            <ActButton
              act={mergeAct}
              input={{ lead_id: lead.id, other_lead_id: trimmedOtherId }}
              disabled={!canMerge}
              reason={isSelfMerge ? t('leadDetail.actions.merge_self') : undefined}
              label={t('leadDetail.actions.merge_submit')}
              size="small"
              anchor="merge-submit"
            />
            <Button
              label={t('leadDetail.actions.merge_by_name')}
              size="small"
              kind="ghost"
              href={go.to('Leads', {})}
              anchor="merge-open-leads"
            />
          </Row>
          <ActAnswer
            act={mergeAct}
            label={t('leadDetail.actions.merge_submit')}
            done={t('leadDetail.actions.merge_done')}
          />

          <Note state="foul">{t('leadDetail.actions.delete_note')}</Note>
          <ActButton
            act={deleteAct}
            input={{ lead_id: lead.id }}
            label={t('leadDetail.actions.delete')}
            kind="danger"
            size="small"
            anchor="lead-delete"
          />
        </Stack>
      </Card>

      <Card level={2} title={t('leadDetail.timeline.title')} anchor="timeline">
        <Stack gap={12}>
          {lead.events_total > lead.events.length ? (
            <Note state="plain">
              {t('leadDetail.timeline.truncated', {
                shown: format.number(lead.events.length),
                total: format.number(lead.events_total),
              })}
            </Note>
          ) : null}
          {lead.events.length === 0 ? (
            <Empty icon="clock">{t('leadDetail.timeline.empty')}</Empty>
          ) : (
            <Timeline
              label={t('leadDetail.timeline.title')}
              items={lead.events.map((ev) => {
                const details: string[] = [];
                if (ev.outcome !== null) {
                  const outcomeLabel = t(outcomeWords[ev.outcome.type]);
                  details.push(
                    ev.outcome.on !== null
                      ? t('leadDetail.timeline.outcome_dated', {
                          outcome: outcomeLabel,
                          date: format.day(ev.outcome.on),
                        })
                      : outcomeLabel,
                  );
                }
                if (ev.from_stage !== null && ev.to_stage !== null) {
                  details.push(
                    t('leadDetail.timeline.stage_transition', {
                      from: t(stageWords[ev.from_stage]),
                      to: t(stageWords[ev.to_stage]),
                    }),
                  );
                }
                if (ev.reply_kind !== null) {
                  details.push(t('leadDetail.timeline.reply_kind', { kind: t(replyWords[ev.reply_kind]) }));
                }
                if (ev.note !== null && ev.note !== '') {
                  details.push(ev.note);
                } else if (ev.by?.name !== undefined) {
                  details.push(ev.by.name);
                }
                return {
                  key: ev.id,
                  when: format.dateTime(ev.at),
                  title: t(eventWords[ev.kind]),
                  detail: details.length > 0 ? details.join(' · ') : undefined,
                };
              })}
            />
          )}
        </Stack>
      </Card>
    </Stack>
  );
}
