/**
 * The profile: what the product is, in a line and in a paragraph, with who wrote it and who confirmed it. A version
 * that waits stands beside the confirmed one. Only a person confirms it (21 section 2).
 */
import { productTypeSchema } from '@superseo/api-contract/ops/main/product';
import { ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Outside, type OutsideText } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Cols,
  Eyebrow,
  Facts,
  Field,
  Input,
  List,
  ListRow,
  Mono,
  Panel,
  Row,
  Rule,
  Select,
  Stack,
  Strong,
  Tag,
  Text,
  useTheme,
} from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { Asking, LinesInput, separator, useTold, WordsInput } from '../../ProductOverview/parts/shared.tsx';
import type { Fact } from './facts.tsx';
import type { NeverSay } from './never-say.tsx';

const { useRead, useForm, useAct } = screenHooks('ProductProfile');

type Read = DataOf<'main', 'product.profile_get'>;
export type Profile = NonNullable<Read['profile']>;
type Version = Read['versions'][number];

/** What a new version of the profile makes old. */
const refresh = [
  'product.profile_get',
  'product.list',
  'product.get',
  'fact.list',
  'fact.never_say_list',
  'audience.list',
] as const;

const typeOptions = productTypeSchema.options;
type ProductType = (typeof typeOptions)[number];

const productTypeWords = {
  store_app: 'product_type.store_app',
  browser_extension: 'product_type.browser_extension',
  desktop_plugin: 'product_type.desktop_plugin',
  open_source: 'product_type.open_source',
  appliance: 'product_type.appliance',
  business_platform: 'product_type.business_platform',
} as const satisfies Record<ProductType, string>;

/** "Written by the Learner on 8 Jan, confirmed by Dana Reyes on 8 Jan". */
export function useWho(): (version: Pick<Version, 'saved' | 'confirmed' | 'run_id'>) => string {
  const { t, format } = useWords();
  return ({ saved, confirmed, run_id }) => {
    const by = saved.by?.name ?? t(run_id === null ? 'productProfile.platform' : 'productProfile.learner');
    const wrote = t('productProfile.profile.wrote', { name: by, day: format.date(saved.at) });
    return confirmed === null
      ? wrote
      : [
          wrote,
          t('productProfile.profile.confirmed', {
            name: confirmed.by?.name ?? t('productProfile.platform'),
            day: format.date(confirmed.at),
          }),
        ].join(separator);
  };
}

function EditProfile({
  product,
  profile,
  onClose,
  onDone,
}: {
  product: Product;
  profile: Profile | null;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const source = {
    one_line: profile?.one_line ?? '',
    description: profile?.description ?? '',
    ...(profile?.proposed_type == null ? {} : { proposed_type: profile.proposed_type }),
    pricing: profile?.pricing ?? '',
    traits: [...(profile?.traits ?? [])],
    surfaces: [...(profile?.surfaces ?? [])],
    name_is_ambiguous: profile?.name_is_ambiguous ?? false,
  };
  const form = useForm('product.profile_save', {
    initial: { product_id: product.id, ...source },
    source,
    refresh,
    onDone: (saved) =>
      onDone(
        t('productProfile.profile.saved', {
          version: saved.profile.version,
          facts: saved.proposed.facts,
          audiences: saved.proposed.audiences,
        }),
      ),
  });
  const type = form.field('proposed_type');
  const ambiguous = form.field('name_is_ambiguous');
  return (
    <Asking
      title={t('productProfile.profile.edit')}
      about={t('productProfile.profile.edit_about')}
      size="large"
      onClose={onClose}
      anchor="edit-profile"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.profile.save')}
          kind="ink"
          anchor="save-profile"
          disabled={!form.isDirty}
          reason={form.isDirty ? undefined : t('productProfile.nothing_changed')}
        />
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{
          one_line: t('productProfile.profile.one_line'),
          description: t('productProfile.profile.description'),
          proposed_type: t('productProfile.profile.type'),
          pricing: t('productProfile.profile.price'),
          traits: t('productProfile.profile.traits'),
          surfaces: t('productProfile.profile.runs_on'),
          name_is_ambiguous: t('productProfile.profile.ambiguous'),
        }}
      />
      <WordsInput
        field={form.field('one_line')}
        label={t('productProfile.profile.one_line')}
        maxLength={500}
        anchor="field-one-line"
      />
      <WordsInput
        field={form.field('description')}
        label={t('productProfile.profile.description')}
        rows={5}
        anchor="field-description"
      />
      <Field
        label={t('productProfile.profile.type')}
        hint={t('productProfile.profile.type_about')}
        error={type.error}
      >
        <Select
          value={type.value ?? null}
          onChange={type.onChange}
          empty={t('productProfile.profile.no_type')}
          closeLabel={words('answer.close')}
          options={typeOptions.map((value) => ({ value, label: t(productTypeWords[value]) }))}
          anchor="field-type"
        />
      </Field>
      <WordsInput
        field={form.field('pricing')}
        label={t('productProfile.profile.price')}
        hint={t('productProfile.profile.price_about')}
        maxLength={4000}
        anchor="field-pricing"
      />
      <LinesInput
        field={form.field('traits')}
        label={t('productProfile.profile.traits')}
        hint={t('productProfile.one_a_line')}
        anchor="field-traits"
      />
      <LinesInput
        field={form.field('surfaces')}
        label={t('productProfile.profile.runs_on')}
        hint={t('productProfile.one_a_line')}
        rows={2}
        anchor="field-surfaces"
      />
      <Checkbox
        label={t('productProfile.profile.ambiguous')}
        detail={t('productProfile.profile.ambiguous_about')}
        checked={ambiguous.value ?? false}
        onChange={ambiguous.onChange}
        anchor="field-ambiguous"
      />
    </Asking>
  );
}

/** The name and the type of the product itself. The type that a person sets wins over the proposed one. */
function EditProduct({
  product,
  onClose,
  onDone,
}: {
  product: Product;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const source = { name: product.name, ...(product.type === null ? {} : { type: product.type }) };
  const form = useForm('product.update', {
    initial: { product_id: product.id, ...source },
    source,
    refresh,
    onDone: () => onDone(t('productProfile.product.saved')),
  });
  const type = form.field('type');
  const name = form.field('name');
  return (
    <Asking
      title={t('productProfile.product.edit')}
      about={t('productProfile.product.edit_about')}
      onClose={onClose}
      anchor="edit-product"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.product.save')}
          kind="ink"
          anchor="save-product"
          disabled={!form.isDirty}
          reason={form.isDirty ? undefined : t('productProfile.nothing_changed')}
        />
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{ name: t('productProfile.product.name'), type: t('productProfile.profile.type') }}
      />
      <Field label={t('productProfile.product.name')} error={name.error}>
        <Input value={name.value ?? ''} onChange={name.onChange} maxLength={100} anchor="field-name" />
      </Field>
      <Field label={t('productProfile.profile.type')} error={type.error}>
        <Select
          value={type.value ?? null}
          onChange={type.onChange}
          empty={t('productProfile.profile.no_type')}
          closeLabel={words('answer.close')}
          options={typeOptions.map((value) => ({ value, label: t(productTypeWords[value]) }))}
          anchor="field-product-type"
        />
      </Field>
    </Asking>
  );
}

/** Everything that the yes would take with it, each with a box: what is taken out becomes rejected. */
function Confirm({
  read,
  version,
  facts,
  neverSay,
  onClose,
  onDone,
}: {
  read: Read;
  version: Profile;
  facts: readonly Fact[];
  neverSay: readonly NeverSay[];
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const [without, setWithout] = useState<readonly string[]>([]);
  const act = useAct('product.profile_confirm', {
    refresh: [...refresh, 'draft.list', 'campaign.list'],
    onDone: ({ confirmed, rejected }) =>
      onDone(
        t('productProfile.confirm.done', {
          facts: format.number(confirmed.facts),
          never_say: format.number(confirmed.never_say),
          audiences: format.number(confirmed.audiences),
          rejected: format.number(rejected.facts + rejected.never_say),
        }),
      ),
  });
  const { proposed } = read;
  const isKept = (id: string) => !without.includes(id);
  const box = (id: string, label: string, detail: string | undefined) => (
    <Checkbox
      key={id}
      label={label}
      detail={detail}
      checked={isKept(id)}
      onChange={(on) => setWithout(on ? without.filter((one) => one !== id) : [...without, id])}
      anchor={`keep-${id}`}
    />
  );
  const those = <Item extends { readonly id: string }>(list: readonly Item[]) =>
    list.filter(({ id }) => !isKept(id)).map(({ id }) => id);
  return (
    <Asking
      title={t('productProfile.confirm.title', { version: format.number(version.version) })}
      about={t('productProfile.confirm.about', {
        facts: format.number(proposed.facts),
        never_say: format.number(proposed.never_say),
        audiences: format.number(proposed.audiences),
      })}
      size="large"
      onClose={onClose}
      anchor="confirm-profile"
      footer={
        <ActButton
          act={act}
          input={{
            product_id: read.product_id,
            version: version.version,
            fingerprint: proposed.fingerprint,
            without_fact_ids: those(facts),
            without_never_say_ids: those(neverSay),
          }}
          label={t('productProfile.confirm.act')}
          kind="primary"
          anchor="confirm-profile-act"
        />
      }
    >
      {facts.length === 0 ? null : (
        <Field label={t('productProfile.confirm.facts')} group>
          {facts.map(({ id, statement, source }) => box(id, statement, source.place ?? undefined))}
        </Field>
      )}
      {neverSay.length === 0 ? null : (
        <Field label={t('productProfile.confirm.never_say')} group>
          {neverSay.map(({ id, value, reason }) => box(id, value, reason === '' ? undefined : reason))}
        </Field>
      )}
      <Text size="small" tone="dim">
        {t('productProfile.person_only')}
      </Text>
    </Asking>
  );
}

/** What the profile says of the product, field by field, and the claims with the words they were read from. */
function Body({
  profile,
  product,
  noteForLearner,
  outside,
  onType,
}: {
  profile: Profile;
  product: Product;
  noteForLearner: string | null;
  outside: readonly OutsideText[];
  onType: (() => void) | null;
}) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const priced = profile.pricing !== '';
  const places = profile.description_from.flatMap(({ place }) => place ?? []);
  const claimRows =
    width === 'phone'
      ? profile.claims.map((claim) => [claim])
      : Array.from({ length: Math.ceil(profile.claims.length / 3) }, (_, rowIndex) =>
          profile.claims.slice(rowIndex * 3, rowIndex * 3 + 3),
        );
  return (
    <Stack gap={16}>
      <Text size="large">{profile.description === '' ? profile.one_line : profile.description}</Text>
      {places.length === 0 ? null : (
        <Row wrap gap={6}>
          <Text size="small" tone="faint">
            {t('productProfile.profile.read_at')}
          </Text>
          {places.map((place) => (
            <Mono key={place} size="tiny" tone="dim">
              {place}
            </Mono>
          ))}
        </Row>
      )}
      <Cols min={280} gap={24}>
        <Facts
          termWidth={104}
          items={[
            {
              key: 'type',
              term: t('productProfile.profile.type'),
              value: (
                <Stack gap={4}>
                  <Row wrap gap={8}>
                    {product.type === null ? (
                      <Text size="small">{t('productProfile.profile.no_type')}</Text>
                    ) : (
                      <Tag>{t(productTypeWords[product.type])}</Tag>
                    )}
                    {onType === null ? null : (
                      <Button
                        label={t('productProfile.product.change')}
                        name={t('productProfile.product.change_name')}
                        size="small"
                        kind="ghost"
                        anchor="change-product"
                        onPress={onType}
                      />
                    )}
                  </Row>
                  {profile.type_reasons === '' ? null : (
                    <Text size="small" tone="dim" anchor="type-reasons">
                      {profile.type_reasons}
                    </Text>
                  )}
                </Stack>
              ),
            },
            { key: 'one_line', term: t('productProfile.profile.one_line'), value: profile.one_line },
            {
              key: 'runs_on',
              term: t('productProfile.profile.runs_on'),
              value:
                profile.surfaces.length === 0 ? t('productProfile.not_said') : format.list(profile.surfaces),
            },
          ]}
        />
        <Facts
          termWidth={104}
          items={[
            {
              key: 'price',
              term: t('productProfile.profile.price'),
              value: priced ? (
                profile.pricing
              ) : (
                <Text size="small" tone="magenta">
                  {t('productProfile.profile.no_price')}
                </Text>
              ),
            },
            {
              key: 'traits',
              term: t('productProfile.profile.traits'),
              value: profile.traits.length === 0 ? t('productProfile.not_said') : format.list(profile.traits),
            },
            {
              key: 'beside',
              term: t('productProfile.profile.beside'),
              value:
                profile.alternatives.length === 0 ? (
                  t('productProfile.profile.nobody_beside')
                ) : (
                  <Stack gap={4} anchor="alternatives">
                    {profile.alternatives.map(({ name, how_it_differs, named_in }) => (
                      <Stack key={name} gap={2}>
                        <Row wrap gap={6}>
                          <Strong>{name}</Strong>
                          {named_in === null ? null : (
                            <Text size="tiny" tone="faint">
                              {t('productProfile.profile.alternative_named', { count: named_in })}
                            </Text>
                          )}
                        </Row>
                        {how_it_differs === null || how_it_differs === '' ? null : (
                          <Text size="small" tone="dim">
                            {how_it_differs}
                          </Text>
                        )}
                      </Stack>
                    ))}
                  </Stack>
                ),
            },
          ]}
        />
      </Cols>
      {noteForLearner === null || noteForLearner === '' ? null : (
        <Panel
          look="well"
          gap={4}
          anchor="note-for-learner"
          label={t('productProfile.profile.note_for_learner')}
        >
          <Eyebrow>{t('productProfile.profile.note_for_learner')}</Eyebrow>
          <Text size="small">{noteForLearner}</Text>
          <Text size="tiny" tone="faint">
            {t('productProfile.profile.note_for_learner_about')}
          </Text>
        </Panel>
      )}
      {profile.claims.length === 0 ? null : (
        <>
          <Rule />
          <Eyebrow>{t('productProfile.profile.claims')}</Eyebrow>
          <Stack gap={12}>
            {claimRows.map((rowClaims, rowIndex) => (
              <View
                key={`claims-row-${rowIndex}`}
                style={{ flexDirection: 'row', gap: 12, alignItems: 'stretch' }}
              >
                {rowClaims.map(({ n, claim, place, has_quote }) => {
                  const quote = has_quote
                    ? outside.find(({ source }) => source.startsWith(`claim ${n}, `))
                    : undefined;
                  return (
                    <View key={n} style={{ flex: 1, minWidth: 0 }}>
                      <Panel look="well" anchor={`claim-${n}`} label={claim}>
                        <Strong>{claim}</Strong>
                        {quote === undefined ? null : <Outside text={quote} short />}
                        {place === null ? null : (
                          <Mono size="tiny" tone="faint">
                            {place}
                          </Mono>
                        )}
                      </Panel>
                    </View>
                  );
                })}
                {width === 'phone'
                  ? null
                  : Array.from({ length: 3 - rowClaims.length }, (_, emptyIndex) => (
                      <View key={`empty-${emptyIndex}`} style={{ flex: 1, minWidth: 0 }} />
                    ))}
              </View>
            ))}
          </Stack>
        </>
      )}
      {profile.gaps.length === 0 ? null : (
        <Stack gap={4}>
          <Eyebrow>{t('productProfile.profile.gaps')}</Eyebrow>
          {profile.gaps.map((gap) => (
            <Text key={gap} size="small" tone="dim">
              {gap}
            </Text>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

/** The confirmed version beside the one that waits, read by its number. */
function Older({ product, version }: { product: Product; version: number }) {
  const { t, format } = useWords();
  const who = useWho();
  const read = useRead('product.profile_get', { product_id: product.id, version }, { events: ['product.*'] });
  return (
    <Card
      title={t('productProfile.profile.in_force', { version: format.number(version) })}
      level={2}
      note={read.state === 'ready' && read.data.profile !== null ? who(read.data.profile) : undefined}
      anchor="profile-confirmed"
    >
      <Reading read={read}>
        {({ profile, note_for_learner }) =>
          profile === null ? null : (
            <Body
              profile={profile}
              product={product}
              noteForLearner={note_for_learner}
              outside={read.outside}
              onType={null}
            />
          )
        }
      </Reading>
    </Card>
  );
}

export function TheProfile({
  product,
  read,
  outside,
  isOld,
  facts,
  neverSay,
  isWhole,
}: {
  product: Product;
  read: Read;
  outside: readonly OutsideText[];
  /** An earlier version is open, which nobody edits. */
  isOld: boolean;
  /** Those that wait, of the sheet and of the list. */
  facts: readonly Fact[];
  neverSay: readonly NeverSay[];
  /** Both were read to their end. Nobody confirms what the dialog could not name. */
  isWhole: boolean;
}) {
  const { t, format } = useWords();
  const who = useWho();
  const [told, tell] = useTold();
  const [open, setOpen] = useState<'edit' | 'product' | 'confirm' | null>(null);
  const { whyNot: saveWhyNot } = useAct('product.profile_save');
  const { whyNot: confirmWhyNot } = useAct('product.profile_confirm');
  const { profile, versions } = read;
  const done = (says: string) => {
    setOpen(null);
    tell(says);
  };
  const waits = profile !== null && profile.state === 'proposed' && !isOld;
  const inForce = versions.find(({ state }) => state === 'confirmed');
  return (
    <Stack gap={12}>
      {told}
      <Card
        title={
          waits
            ? t('productProfile.profile.waits', { version: format.number(profile.version) })
            : t('productProfile.profile.title')
        }
        level={2}
        note={profile === null ? undefined : who(profile)}
        anchor="profile"
        edge={waits ? 'magenta' : 'line'}
        actions={
          isOld ? undefined : (
            <Row gap={8}>
              {waits ? <Chip state="magenta">{t('productProfile.waits_for_you')}</Chip> : null}
              <Button
                label={t('productProfile.edit')}
                name={t('productProfile.edit_profile')}
                icon="edit"
                size="small"
                anchor="open-edit-profile"
                disabled={saveWhyNot !== null}
                reason={saveWhyNot ?? undefined}
                call={{ operation: 'product.profile_save', input: { product_id: product.id } }}
                onPress={() => setOpen('edit')}
              />
            </Row>
          )
        }
        footer={
          waits ? (
            <Row wrap gap={12}>
              <Button
                label={t('productProfile.confirm.open', { version: format.number(profile.version) })}
                kind="primary"
                icon="check"
                anchor="open-confirm-profile"
                disabled={!isWhole || confirmWhyNot !== null}
                reason={confirmWhyNot ?? (!isWhole ? t('productProfile.confirm.loading_lists') : undefined)}
                call={{ operation: 'product.profile_confirm', input: { product_id: product.id } }}
                onPress={() => setOpen('confirm')}
              />
              <Text size="small" tone="dim">
                {t('productProfile.person_only')}
              </Text>
            </Row>
          ) : undefined
        }
      >
        {profile === null ? (
          <Text tone="dim">{t('productProfile.profile.none')}</Text>
        ) : (
          <Body
            profile={profile}
            product={product}
            noteForLearner={read.note_for_learner}
            outside={outside}
            onType={isOld ? null : () => setOpen('product')}
          />
        )}
      </Card>
      {waits && inForce !== undefined ? <Older product={product} version={inForce.version} /> : null}
      {open === 'edit' ? (
        <EditProfile product={product} profile={profile} onClose={() => setOpen(null)} onDone={done} />
      ) : null}
      {open === 'product' ? (
        <EditProduct product={product} onClose={() => setOpen(null)} onDone={done} />
      ) : null}
      {open === 'confirm' && profile !== null ? (
        <Confirm
          read={read}
          version={profile}
          facts={facts}
          neverSay={neverSay}
          onClose={() => setOpen(null)}
          onDone={done}
        />
      ) : null}
    </Stack>
  );
}

/** Every version, the newest first. One that is pressed opens in the place of the newest. */
export function Versions({
  versions,
  open,
  onOpen,
  onClose,
}: {
  versions: readonly Version[];
  open: number | null;
  onOpen: (version: number | null) => void;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const who = useWho();
  return (
    <Asking title={t('productProfile.versions')} onClose={onClose} anchor="versions">
      <List label={t('productProfile.versions')}>
        {versions.map((version, at) => (
          <ListRow
            key={version.id}
            title={t('productProfile.version', { version: format.number(version.version) })}
            anchor={`version-${version.version}`}
            last={at === versions.length - 1}
            selected={open === null ? at === 0 : open === version.version}
            onPress={() => onOpen(at === 0 ? null : version.version)}
            meta={
              <Text size="small" tone="dim">
                {who(version)}
              </Text>
            }
          />
        ))}
      </List>
    </Asking>
  );
}
