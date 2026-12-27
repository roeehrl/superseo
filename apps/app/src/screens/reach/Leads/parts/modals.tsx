/** Modals for lead.add, lead.import, lead.find, and lead.merge on Leads. Chapter 18a section 11.3. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Field, Input, Modal, Note, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { kinds, kindWords, type Lead, type LeadKind } from './shared.ts';

const { useAct, useGo } = screenHooks('Leads');

/** RFC-4180 style CSV line parser supporting quoted fields containing commas and escaped quotes. */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? '';
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function AddLeadModal({
  open,
  defaultProductId,
  onClose,
}: {
  open: boolean;
  defaultProductId: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const [productId, setProductId] = useState(defaultProductId);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<LeadKind>('buyer');
  const [domain, setDomain] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [citySource, setCitySource] = useState('');
  const [peopleCount, setPeopleCount] = useState('');
  const [peopleCountSource, setPeopleCountSource] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceNote, setSourceNote] = useState('');

  useEffect(() => {
    if (open) setProductId(defaultProductId);
  }, [open, defaultProductId]);

  const add = useAct('lead.add', {
    refresh: ['lead.list'],
    onDone: () => {
      setName('');
      setDomain('');
      setCountry('');
      setCity('');
      setCitySource('');
      setPeopleCount('');
      setPeopleCountSource('');
      setSourceUrl('');
      setSourceNote('');
      onClose();
    },
  });

  const parsedCount = Number.parseInt(peopleCount.trim(), 10);
  const effectiveProductId = productId || defaultProductId || products[0]?.id || '';

  return (
    <Modal
      open={open}
      title={t('leads.add.title')}
      closeLabel={t('leads.cancel')}
      onClose={onClose}
      anchor="add-lead-modal"
      footer={
        <>
          <Button label={t('leads.cancel')} onPress={onClose} />
          <ActButton
            act={add}
            input={{
              product_id: effectiveProductId,
              name: name.trim(),
              kind,
              source: 'person',
              ...(domain.trim() === '' ? {} : { domain: domain.trim() }),
              ...(country.trim() === '' ? {} : { country: country.trim() }),
              ...(city.trim() === '' ? {} : { city: city.trim() }),
              ...(citySource.trim() === '' ? {} : { city_source_url: citySource.trim() }),
              ...(!Number.isNaN(parsedCount) && parsedCount > 0 ? { people_count: parsedCount } : {}),
              ...(peopleCountSource.trim() === ''
                ? {}
                : { people_count_source_url: peopleCountSource.trim() }),
              ...(sourceUrl.trim() === '' ? {} : { source_url: sourceUrl.trim() }),
              ...(sourceNote.trim() === '' ? {} : { source_note: sourceNote.trim() }),
              people: [],
              facts: [],
            }}
            label={t('leads.add.submit')}
            disabled={effectiveProductId === '' || name.trim() === ''}
            kind="ink"
            anchor="add-lead-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <ActAnswer act={add} label={t('leads.add.submit')} />
        <Field label={t('leads.add.product')}>
          <Select
            value={effectiveProductId}
            onChange={setProductId}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            closeLabel={t('leads.cancel')}
          />
        </Field>
        <Field label={t('leads.add.name')}>
          <Input value={name} onChange={setName} anchor="add-lead-name" />
        </Field>
        <Field label={t('leads.add.kind')}>
          <Select
            value={kind}
            onChange={(val) => setKind(val as LeadKind)}
            options={kinds.map((one) => ({ value: one, label: t(kindWords[one]) }))}
            closeLabel={t('leads.cancel')}
          />
        </Field>
        <Field label={t('leads.add.domain')}>
          <Input value={domain} onChange={setDomain} anchor="add-lead-domain" />
        </Field>
        <Field label={t('leads.add.country')}>
          <Input value={country} onChange={setCountry} anchor="add-lead-country" />
        </Field>
        <Field label={t('leads.add.city')}>
          <Input value={city} onChange={setCity} anchor="add-lead-city" />
        </Field>
        <Field label={t('leads.add.city_source')}>
          <Input value={citySource} onChange={setCitySource} type="url" anchor="add-lead-city-source" />
        </Field>
        <Field label={t('leads.add.people_count')}>
          <Input value={peopleCount} onChange={setPeopleCount} type="number" anchor="add-lead-people-count" />
        </Field>
        <Field label={t('leads.add.people_count_source')}>
          <Input
            value={peopleCountSource}
            onChange={setPeopleCountSource}
            type="url"
            anchor="add-lead-people-count-source"
          />
        </Field>
        <Field label={t('leads.add.source_url')}>
          <Input value={sourceUrl} onChange={setSourceUrl} type="url" anchor="add-lead-source-url" />
        </Field>
        <Field label={t('leads.add.source_note')} hint={t('leads.add.source_note_hint')}>
          <Input value={sourceNote} onChange={setSourceNote} anchor="add-lead-source-note" />
        </Field>
      </Stack>
    </Modal>
  );
}

export function ImportLeadsModal({
  open,
  defaultProductId,
  onClose,
}: {
  open: boolean;
  defaultProductId: string;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const [productId, setProductId] = useState(defaultProductId);
  const [raw, setRaw] = useState('');

  useEffect(() => {
    if (open) setProductId(defaultProductId);
  }, [open, defaultProductId]);

  const importAct = useAct('lead.import', {
    refresh: ['lead.list'],
    onDone: () => {
      setRaw('');
      onClose();
    },
  });

  const effectiveProductId = productId || defaultProductId || products[0]?.id || '';
  const rows = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 50)
    .map((line) => {
      const [name = '', domain, country, city, peopleRaw, sourceUrl] = parseCsvLine(line);
      const count = peopleRaw ? Number.parseInt(peopleRaw, 10) : Number.NaN;
      return {
        name,
        ...(domain ? { domain } : {}),
        ...(country ? { country } : {}),
        ...(city ? { city } : {}),
        ...(!Number.isNaN(count) && count > 0 ? { people_count: count } : {}),
        ...(sourceUrl ? { source_url: sourceUrl } : {}),
        people: [],
        facts: [],
      };
    })
    .filter((row) => row.name !== '');

  return (
    <Modal
      open={open}
      title={t('leads.import.title')}
      closeLabel={t('leads.cancel')}
      onClose={onClose}
      anchor="import-leads-modal"
      footer={
        <>
          <Button label={t('leads.cancel')} onPress={onClose} />
          <ActButton
            act={importAct}
            input={{ product_id: effectiveProductId, leads: rows }}
            disabled={effectiveProductId === '' || rows.length === 0}
            reason={rows.length === 0 ? t('leads.import.no_rows') : undefined}
            label={t('leads.import.submit')}
            kind="ink"
            anchor="import-leads-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <ActAnswer
          act={importAct}
          label={t('leads.import.submit')}
          done={
            importAct.now.state === 'ok'
              ? t('leads.import.done', {
                  added: format.number(importAct.now.data.added.length),
                  existing: format.number(importAct.now.data.were_there.length),
                  skipped: format.number(importAct.now.data.not_added.length),
                })
              : undefined
          }
        />
        <Field label={t('leads.import.product')}>
          <Select
            value={effectiveProductId}
            onChange={setProductId}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            closeLabel={t('leads.cancel')}
          />
        </Field>
        <Field label={t('leads.import.rows')} hint={t('leads.import.hint')}>
          <Textarea
            value={raw}
            onChange={setRaw}
            rows={6}
            placeholder={t('leads.import.placeholder')}
            anchor="import-leads-rows"
          />
        </Field>
        {rows.length === 0 ? (
          <Text size="small" tone="faint">
            {t('leads.import.no_rows')}
          </Text>
        ) : null}
      </Stack>
    </Modal>
  );
}

export function FindLeadsModal({
  open,
  defaultProductId,
  defaultProductKey,
  leads,
  onClose,
}: {
  open: boolean;
  defaultProductId: string;
  defaultProductKey: string;
  leads: readonly Lead[];
  onClose: () => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const [productId, setProductId] = useState(defaultProductId);
  const [mostRaw, setMostRaw] = useState('20');

  useEffect(() => {
    if (open) setProductId(defaultProductId);
  }, [open, defaultProductId]);

  const find = useAct('lead.find', {
    refresh: ['run.list', 'lead.list'],
  });

  const effectiveProductId = productId || defaultProductId || products[0]?.id || '';
  const selectedProduct = products.find((p) => p.id === effectiveProductId) ?? null;
  const profileKey = selectedProduct?.key ?? defaultProductKey;
  const productLeads = leads.filter((lead) => lead.product_id === effectiveProductId);
  const hasKnownAudience = productLeads.some((lead) => lead.audience !== null);
  const confirmedMissingAudience = productLeads.length > 0 && !hasKnownAudience;
  const most = Math.max(1, Math.min(50, Number.parseInt(mostRaw, 10) || 20));
  const data = find.now.state === 'ok' ? find.now.data : null;

  return (
    <Modal
      open={open}
      title={t('leads.find.title')}
      closeLabel={t('leads.cancel')}
      onClose={onClose}
      anchor="find-leads-modal"
      footer={
        <>
          <Button label={t('leads.cancel')} onPress={onClose} />
          <ActButton
            act={find}
            input={{ product_id: effectiveProductId, most }}
            disabled={effectiveProductId === '' || confirmedMissingAudience}
            reason={confirmedMissingAudience ? t('leads.find.no_audience') : undefined}
            label={t('leads.find.submit')}
            kind="sea"
            anchor="find-leads-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <ActAnswer
          act={find}
          label={t('leads.find.submit')}
          done={
            data === null
              ? undefined
              : data.was_running
                ? t('leads.find.already_running')
                : t('leads.find.done', { count: data.most })
          }
        />
        <Field label={t('leads.find.product')}>
          <Select
            value={effectiveProductId}
            onChange={setProductId}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            closeLabel={t('leads.cancel')}
          />
        </Field>
        <Field label={t('leads.find.most')} hint={t('leads.find.most_hint')}>
          <Input value={mostRaw} onChange={setMostRaw} type="number" anchor="find-leads-most" />
        </Field>
        {confirmedMissingAudience ? (
          <Note state="watch">{t('leads.find.no_audience')}</Note>
        ) : !hasKnownAudience ? (
          <Text size="small" tone="dim">
            {t('leads.find.audience_unknown')}
          </Text>
        ) : null}
        {profileKey === '' ? null : (
          <Button
            label={t('leads.find.profile_link')}
            size="small"
            kind="ghost"
            href={go.to('ProductProfile', { product: profileKey })}
          />
        )}
      </Stack>
    </Modal>
  );
}

export function MergeLeadsModal({
  open,
  leads,
  onClose,
}: {
  open: boolean;
  leads: readonly Lead[];
  onClose: () => void;
}) {
  const { t } = useWords();
  const [keepId, setKeepId] = useState(leads[0]?.id ?? '');
  const [dropId, setDropId] = useState(leads[1]?.id ?? '');

  useEffect(() => {
    if (open) {
      const first = leads[0]?.id ?? '';
      const second = leads.find((l) => l.id !== first)?.id ?? '';
      setKeepId(first);
      setDropId(second);
    }
  }, [open, leads]);

  const merge = useAct('lead.merge', {
    refresh: ['lead.list'],
    onDone: onClose,
  });

  const effectiveKeep = leads.some((l) => l.id === keepId) ? keepId : (leads[0]?.id ?? '');
  const effectiveDrop = leads.some((l) => l.id === dropId && l.id !== effectiveKeep)
    ? dropId
    : (leads.find((l) => l.id !== effectiveKeep)?.id ?? '');
  const keepOptions = leads.map((l) => ({ value: l.id, label: l.name }));
  const dropOptions = leads
    .filter((l) => l.id !== effectiveKeep)
    .map((l) => ({ value: l.id, label: l.name }));
  const canMerge = effectiveKeep !== '' && effectiveDrop !== '' && effectiveKeep !== effectiveDrop;

  return (
    <Modal
      open={open}
      title={t('leads.merge.title')}
      closeLabel={t('leads.cancel')}
      onClose={onClose}
      anchor="merge-leads-modal"
      footer={
        <>
          <Button label={t('leads.cancel')} onPress={onClose} />
          <ActButton
            act={merge}
            input={{ lead_id: effectiveKeep, other_lead_id: effectiveDrop }}
            disabled={!canMerge}
            label={t('leads.merge.submit')}
            kind="ink"
            anchor="merge-leads-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <ActAnswer
          act={merge}
          label={t('leads.merge.submit')}
          done={
            merge.now.state === 'ok' ? t('leads.merge.done', { name: merge.now.data.lead.name }) : undefined
          }
        />
        <Text size="small" tone="dim">
          {t('leads.merge.hint')}
        </Text>
        <Field label={t('leads.merge.keep')}>
          <Select
            value={effectiveKeep}
            onChange={(next) => {
              setKeepId(next);
              if (next === effectiveDrop) {
                setDropId(leads.find((l) => l.id !== next)?.id ?? '');
              }
            }}
            options={keepOptions}
            closeLabel={t('leads.cancel')}
          />
        </Field>
        <Field label={t('leads.merge.drop')}>
          <Select
            value={effectiveDrop}
            onChange={setDropId}
            options={dropOptions}
            closeLabel={t('leads.cancel')}
          />
        </Field>
      </Stack>
    </Modal>
  );
}
