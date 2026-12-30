/** Proposed profile form and audiences for Onboard3Profile (18a §7.4). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { OutsideTexts, ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Outside } from '@superseo/screens/records';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Col,
  Empty,
  Field,
  List,
  ListRow,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { formatShortSourceRef } from './format.ts';

const { useForm, useGo } = screenHooks('Onboard3Profile');

/** Playbook trait vocabulary from 08-playbooks.md §1. */
const knownTraits = [
  'free',
  'freemium',
  'paid',
  'ios',
  'android',
  'mac',
  'windows',
  'web',
  'store',
  'direct_download',
  'package_manager',
  'self_hosted',
  'open_licence',
  'source_available',
  'closed',
  'has_site',
  'audio_plugin',
  'agent_tool',
  'one_profession',
  'hr_buyer',
  'via_partners',
  'launched',
] as const;

type Profile = NonNullable<DataOf<'main', 'product.profile_get'>['profile']>;
type AudiencePage = DataOf<'main', 'audience.list'>;

type WrittenFrom = Profile['one_line_from'];

function formatWrittenFrom(from: WrittenFrom, sourceNames: ReadonlyMap<string, string>): string | null {
  const parts = from
    .map((entry) => {
      const sourceName = entry.source_id !== null ? sourceNames.get(entry.source_id) : undefined;
      const cleanPlace = entry.place !== null ? formatShortSourceRef(entry.place) : null;
      if (sourceName !== undefined && cleanPlace !== null) {
        return cleanPlace.toLowerCase().startsWith(sourceName.toLowerCase())
          ? cleanPlace
          : `${sourceName} · ${cleanPlace}`;
      }
      return cleanPlace ?? sourceName ?? null;
    })
    .filter((value): value is string => value !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

export function ProfileCard({
  productId,
  profile,
  audiences,
  sourceNames,
  outside,
  runId,
}: {
  productId: string;
  profile: Profile;
  audiences: ReadPages<AudiencePage>;
  sourceNames: ReadonlyMap<string, string>;
  outside: OutsideTexts;
  runId: string | null;
}) {
  const { t } = useWords();
  const go = useGo();
  const form = useForm('product.profile_save', {
    initial: {
      product_id: productId,
      one_line: profile.one_line,
      description: profile.description,
      traits: [...profile.traits],
    },
    source: {
      one_line: profile.one_line,
      description: profile.description,
      traits: [...profile.traits],
    },
    record: `${productId}:${profile.id}`,
    sourceBy: profile.saved.by?.name,
    refresh: ['product.profile_get', 'product.get'],
  });
  const oneLine = form.field('one_line');
  const description = form.field('description');
  const traitsField = form.field('traits');
  const selectedTraits = traitsField.value ?? [];
  const allTraits = [...new Set<string>([...knownTraits, ...profile.traits, ...selectedTraits])];
  const toggleTrait = (trait: string, next: boolean) => {
    traitsField.onChange(
      next
        ? [...new Set([...selectedTraits, trait])]
        : selectedTraits.filter((existing) => existing !== trait),
    );
  };
  const runWay = runId !== null ? go.way('RunDetail', { run: runId }) : null;

  const oneLineFrom = formatWrittenFrom(profile.one_line_from, sourceNames);
  const descriptionFrom = formatWrittenFrom(profile.description_from, sourceNames);
  return (
    <Card
      title={t('onboard3Profile.profile.title')}
      level={2}
      note={t('onboard3Profile.profile.version_note', { version: profile.version })}
      actions={
        <Row gap={8}>
          <Chip state={profile.state === 'confirmed' ? 'fair' : 'sea'}>
            {t(
              profile.state === 'confirmed'
                ? 'onboard3Profile.profile.confirmed'
                : 'onboard3Profile.profile.proposed',
            )}
          </Chip>
          {runWay !== null ? (
            <Button
              label={t('onboard3Profile.show_work')}
              size="small"
              kind="ghost"
              iconEnd="right"
              {...runWay}
            />
          ) : null}
        </Row>
      }
    >
      <Stack gap={16}>
        {form.changed !== null ? (
          <ChangedNote
            changed={form.changed}
            labels={{
              one_line: t('onboard3Profile.profile.one_line'),
              description: t('onboard3Profile.profile.description'),
              traits: t('onboard3Profile.profile.traits'),
            }}
          />
        ) : null}
        <ActAnswer
          act={form.act}
          label={t('onboard3Profile.profile.save')}
          done={t('onboard3Profile.profile.saved')}
        />
        <Field
          label={t('onboard3Profile.profile.one_line')}
          hint={
            oneLineFrom !== null
              ? t('onboard3Profile.profile.from_label', { sources: oneLineFrom })
              : undefined
          }
          error={oneLine.error}
        >
          <Textarea
            anchor="profile-one-line"
            value={oneLine.value ?? ''}
            onChange={oneLine.onChange}
            rows={2}
          />
        </Field>
        <Field
          label={t('onboard3Profile.profile.description')}
          hint={
            descriptionFrom !== null
              ? `${t('onboard3Profile.profile.description_hint')} ${t('onboard3Profile.profile.from_label', { sources: descriptionFrom })}`
              : t('onboard3Profile.profile.description_hint')
          }
          error={description.error}
        >
          <Textarea
            anchor="profile-description"
            value={description.value ?? ''}
            onChange={description.onChange}
            rows={6}
          />
        </Field>
        <Field
          label={t('onboard3Profile.profile.traits')}
          hint={t('onboard3Profile.profile.traits_hint')}
          error={traitsField.error}
          group
        >
          <Row wrap gap={12}>
            {allTraits.map((trait) => (
              <Checkbox
                key={trait}
                label={trait.replaceAll('_', ' ')}
                checked={selectedTraits.includes(trait)}
                onChange={(checked) => toggleTrait(trait, checked)}
                anchor={`profile-trait-${trait}`}
              />
            ))}
          </Row>
        </Field>
        <Row>
          <ActButton
            form={form}
            label={t('onboard3Profile.profile.save')}
            kind="ink"
            size="small"
            anchor="profile-save"
            disabled={!form.isDirty}
            elsewhere
          />
        </Row>

        <Col gap={8}>
          <Text size="small" weight={600}>
            {t('onboard3Profile.profile.audiences')}
          </Text>
          <ListReading read={audiences} empty={<Empty>{t('onboard3Profile.profile.audiences_empty')}</Empty>}>
            {(items) => (
              <List label={t('onboard3Profile.profile.audiences')}>
                {items.map((aud, index) => {
                  const audFrom = formatWrittenFrom(aud.written_from, sourceNames);
                  const metaParts = [
                    ...(aud.description !== '' ? [aud.description] : []),
                    ...(audFrom !== null
                      ? [t('onboard3Profile.profile.from_label', { sources: audFrom })]
                      : []),
                  ];
                  return (
                    <ListRow
                      key={aud.id}
                      anchor={`audience-row-${aud.id}`}
                      last={index === items.length - 1}
                      title={aud.name}
                      meta={metaParts.length > 0 ? metaParts.join(' · ') : undefined}
                      trail={
                        <Chip state={aud.state === 'confirmed' ? 'fair' : 'sea'}>
                          {t(
                            aud.state === 'confirmed'
                              ? 'onboard3Profile.profile.audience_confirmed'
                              : 'onboard3Profile.profile.audience_proposed',
                          )}
                        </Chip>
                      }
                    />
                  );
                })}
              </List>
            )}
          </ListReading>
        </Col>

        {profile.claims.some((claim) => claim.has_quote) && outside.length > 0 ? (
          <Col gap={8}>
            <Text size="small" weight={600}>
              {t('onboard3Profile.profile.claims_title')}
            </Text>
            {outside.slice(0, 3).map((entry) => (
              <Outside key={`${entry.source}-${entry.read_at}`} text={entry} short />
            ))}
          </Col>
        ) : null}
      </Stack>
    </Card>
  );
}
