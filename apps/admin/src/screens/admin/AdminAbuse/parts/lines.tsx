/** The platform's levels for a warning and for a pause, for every organization, and the form that changes them. */
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { type InputOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { type Changed, ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Col,
  Cols,
  Drawer,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Stack,
  Text,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import { healthReadings, isBlank, type Levels } from './abuse.ts';
import { ReasonField } from './reason.tsx';

const { useForm } = screenHooks('AdminAbuse');

type NewLevels = InputOf<'admin', 'abuse.limit_set'>['levels'];
type Unit = 'count' | 'days' | 'hours' | 'percent';

/** Each number of the levels by its place in them, with the words of its field. */
const fields = [
  { path: 'hard_bounce.warn_in_day', label: 'adminAbuse.field.bounce_warn', unit: 'count' },
  { path: 'hard_bounce.pause_in_day', label: 'adminAbuse.field.bounce_pause', unit: 'count' },
  { path: 'hard_bounce.pause_in_days.count', label: 'adminAbuse.field.bounce_count', unit: 'count' },
  { path: 'hard_bounce.pause_in_days.days', label: 'adminAbuse.field.bounce_days', unit: 'days' },
  { path: 'hard_bounce.pause_rate_percent_over', label: 'adminAbuse.field.bounce_rate', unit: 'percent' },
  { path: 'hard_bounce.rate_days', label: 'adminAbuse.field.rate_days', unit: 'days' },
  { path: 'hard_bounce.rate_sent_least', label: 'adminAbuse.field.rate_least', unit: 'count' },
  { path: 'policy_block.pause_count', label: 'adminAbuse.field.policy', unit: 'count' },
  { path: 'complaint.sequence_count', label: 'adminAbuse.field.complaint_sequence', unit: 'count' },
  { path: 'complaint.mailbox_in_days.count', label: 'adminAbuse.field.complaint_count', unit: 'count' },
  { path: 'complaint.mailbox_in_days.days', label: 'adminAbuse.field.complaint_days', unit: 'days' },
  { path: 'google_spam_rate_percent.warn', label: 'adminAbuse.field.spam_warn', unit: 'percent' },
  { path: 'google_spam_rate_percent.pause', label: 'adminAbuse.field.spam_pause', unit: 'percent' },
  { path: 'unsubscribes.warn', label: 'adminAbuse.field.leave_warn', unit: 'count' },
  { path: 'unsubscribes.pause_sequence', label: 'adminAbuse.field.leave_pause', unit: 'count' },
  { path: 'provider_limit_resume_after_hours', label: 'adminAbuse.field.resume', unit: 'hours' },
  { path: 'no_sync_unhealthy_after_hours', label: 'adminAbuse.field.sync', unit: 'hours' },
  { path: 'self_pauses.count', label: 'adminAbuse.field.self_count', unit: 'count' },
  { path: 'self_pauses.days', label: 'adminAbuse.field.self_days', unit: 'days' },
] as const satisfies readonly { readonly path: string; readonly label: string; readonly unit: Unit }[];
type Path = (typeof fields)[number]['path'];

const most = { count: 1000, days: 90, hours: 168, percent: 100 } as const satisfies Record<Unit, number>;
const unitWords = {
  count: 'adminAbuse.unit.count',
  days: 'adminAbuse.unit.days',
  hours: 'adminAbuse.unit.hours',
  percent: 'adminAbuse.unit.percent',
} as const satisfies Record<Unit, string>;

interface Nested {
  readonly [key: string]: number | Nested;
}

function numberAt(levels: Levels, path: Path): number {
  let at: number | Nested = levels;
  for (const key of path.split('.')) at = (at as Nested)[key] ?? 0;
  return at as number;
}

/** What a field holds, or null where that is no level: none can be set to never pause. */
function levelOf(unit: Unit, typed: string): number | null {
  const text = typed.trim();
  if (!(unit === 'percent' ? /^\d+(\.\d+)?$/ : /^\d+$/).test(text)) return null;
  const value = Number(text);
  return value > 0 && value <= most[unit] ? value : null;
}

const put = (into: Nested, [key = '', ...rest]: readonly string[], value: number): Nested => ({
  ...into,
  [key]: rest.length === 0 ? value : put(into[key] as Nested, rest, value),
});

type Edits = Partial<Record<Path, string>>;

/** The parts that changed, each whole, as the operation takes them. */
export function changedParts(levels: Levels, edits: Edits): NewLevels {
  let next: Nested = levels;
  const parts = new Set<string>();
  for (const { path, unit } of fields) {
    const typed = edits[path];
    const value = typed === undefined ? null : levelOf(unit, typed);
    if (value === null || value === numberAt(levels, path)) continue;
    const place = path.split('.');
    next = put(next, place, value);
    parts.add(place[0] ?? '');
  }
  return Object.fromEntries(Object.entries(next).filter(([key]) => parts.has(key))) as NewLevels;
}

function LinesForm({ levels, onDone }: { levels: Levels; onDone: () => void }) {
  const { t } = useWords();
  const [edits, setEdits] = useState<Edits>({});
  const [baseLevels, setBaseLevels] = useState<Levels>(levels);
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const form = useForm('abuse.limit_set', { initial: {}, refresh: healthReadings, onDone });
  const reason = form.field('reason');
  const levelsKey = JSON.stringify(levels);
  const baseKey = JSON.stringify(baseLevels);
  const isDirty = Object.keys(edits).length > 0 || form.isDirty;
  useEffect(() => {
    if (!isDirty && levelsKey !== baseKey) {
      setBaseLevels(levels);
      setSettledKey(null);
    }
  }, [isDirty, levels, levelsKey, baseKey]);
  const isWrong = ({ path, unit }: (typeof fields)[number]) =>
    edits[path] !== undefined && levelOf(unit, edits[path]) === null;
  const hasWrong = fields.some(isWrong);
  const isSame = Object.keys(form.values.levels ?? {}).length === 0;
  const isEmpty = isBlank(reason.value);
  const change = (path: Path, typed: string) => {
    const next = { ...edits, [path]: typed };
    setEdits(next);
    const parts = changedParts(baseLevels, next);
    form.set({ levels: Object.keys(parts).length === 0 ? undefined : parts });
  };
  const changed: Changed<InputOf<'admin', 'abuse.limit_set'>> | null =
    isDirty && levelsKey !== baseKey && settledKey !== levelsKey && !form.act.isBusy
      ? {
          by: null,
          fields: [
            {
              name: 'levels',
              theirs: Object.fromEntries(
                Object.entries(levels).filter(
                  ([section, value]) =>
                    JSON.stringify(baseLevels[section as keyof Levels]) !== JSON.stringify(value),
                ),
              ),
              yours: form.values.levels ?? {},
            },
          ],
          takeTheirs: () => {
            const changedSections = new Set(
              Object.entries(levels)
                .filter(
                  ([section, value]) =>
                    JSON.stringify(baseLevels[section as keyof Levels]) !== JSON.stringify(value),
                )
                .map(([section]) => section),
            );
            const nextEdits = Object.fromEntries(
              Object.entries(edits).filter(([path]) => !changedSections.has(path.split('.')[0] ?? '')),
            ) as Edits;
            setBaseLevels(levels);
            setEdits(nextEdits);
            setSettledKey(null);
            const parts = changedParts(levels, nextEdits);
            form.set({ levels: Object.keys(parts).length === 0 ? undefined : parts });
          },
          keepMine: () => setSettledKey(levelsKey),
        }
      : null;
  return (
    <Stack>
      <ChangedNote changed={changed} labels={{ levels: t('adminAbuse.lines.title') }} />
      <Text size="small" tone="dim">
        {t('adminAbuse.lines.set_about')}
      </Text>
      <Cols min={240}>
        {fields.map((field) => (
          <Field
            key={field.path}
            label={t(field.label)}
            error={
              isWrong(field)
                ? t(field.unit === 'percent' ? 'adminAbuse.lines.wrong_percent' : 'adminAbuse.lines.wrong', {
                    most: String(most[field.unit]),
                  })
                : form.errors[`levels.${field.path}`]
            }
          >
            <Input
              value={edits[field.path] ?? String(numberAt(baseLevels, field.path))}
              unit={t(unitWords[field.unit])}
              onChange={(typed) => change(field.path, typed)}
              maxLength={8}
              anchor={`set-${field.path}`}
            />
          </Field>
        ))}
      </Cols>
      <ReasonField
        label={t('adminAbuse.reason.label')}
        hint={t('adminAbuse.reason.hint')}
        field={reason}
        anchor="lines-reason"
      />
      <ActButton
        form={form}
        label={t('adminAbuse.lines.set')}
        kind="danger"
        anchor="lines-set"
        disabled={isSame || hasWrong || isEmpty}
        reason={
          hasWrong
            ? t('adminAbuse.lines.has_wrong')
            : isSame
              ? t('adminAbuse.lines.same')
              : isEmpty
                ? t('adminAbuse.reason.first')
                : undefined
        }
      />
    </Stack>
  );
}

export function Lines({ levels }: { levels: Levels }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const why = useWhyNot('abuse.limit_set');
  const [isOpen, setOpen] = useState(false);
  const [isTold, setTold] = useState(false);
  const percent = (value: number) => format.percent(value / 100, 2);
  const {
    hard_bounce: bounce,
    policy_block,
    complaint,
    google_spam_rate_percent: spam,
    unsubscribes,
    self_pauses,
  } = levels;
  const pausesAt = (at: string) => t('adminAbuse.lines.pauses_at', { at });
  const rows: readonly {
    readonly key: string;
    readonly name: string;
    readonly warns: string | null;
    readonly pauses: string | null;
    /** At how many the sequence pauses that it came from, and not the mailbox. */
    readonly sequence?: number;
  }[] = [
    {
      key: 'hard_bounce',
      name: t('adminAbuse.figure.bounces'),
      warns: t('adminAbuse.lines.in_day', { count: bounce.warn_in_day }),
      pauses: pausesAt(
        [
          t('adminAbuse.lines.in_day', { count: bounce.pause_in_day }),
          t('adminAbuse.lines.in_days', {
            n: format.number(bounce.pause_in_days.count),
            days: format.number(bounce.pause_in_days.days),
          }),
          t('adminAbuse.lines.rate', {
            share: percent(bounce.pause_rate_percent_over),
            days: format.number(bounce.rate_days),
            least: format.number(bounce.rate_sent_least),
          }),
        ].join(dotOr(t('adminAbuse.lines.or'))),
      ),
    },
    {
      key: 'policy_block',
      name: t('adminAbuse.also.policy'),
      warns: null,
      pauses: pausesAt(t('adminAbuse.lines.in_day', { count: policy_block.pause_count })),
    },
    {
      key: 'complaint',
      name: t('adminAbuse.figure.complaints'),
      warns: null,
      sequence: complaint.sequence_count,
      pauses: pausesAt(
        t('adminAbuse.lines.in_days', {
          n: format.number(complaint.mailbox_in_days.count),
          days: format.number(complaint.mailbox_in_days.days),
        }),
      ),
    },
    {
      key: 'google_spam_rate_percent',
      name: t('adminAbuse.against.google_spam_rate'),
      warns: percent(spam.warn),
      pauses: pausesAt(percent(spam.pause)),
    },
    {
      key: 'unsubscribes',
      name: t('adminAbuse.also.unsubscribes'),
      warns: format.number(unsubscribes.warn),
      pauses: null,
      sequence: unsubscribes.pause_sequence,
    },
    {
      key: 'provider_limit',
      name: t('adminAbuse.lines.provider_limit'),
      warns: null,
      pauses: t('adminAbuse.lines.goes_on', { count: levels.provider_limit_resume_after_hours }),
    },
    {
      key: 'no_sync',
      name: t('adminAbuse.lines.no_sync'),
      warns: t('adminAbuse.lines.after', { count: levels.no_sync_unhealthy_after_hours }),
      pauses: null,
    },
    {
      key: 'self_pauses',
      name: t('adminAbuse.lines.self_pauses'),
      warns: t('adminAbuse.lines.in_days', {
        n: format.number(self_pauses.count),
        days: format.number(self_pauses.days),
      }),
      pauses: t('adminAbuse.lines.speaks'),
    },
  ];
  return (
    <Card
      title={t('adminAbuse.lines.title')}
      level={2}
      note={t('adminAbuse.lines.about')}
      anchor="lines"
      body="flush"
      footer={
        <Text size="small" tone="dim">
          {t('adminAbuse.lines.low')}
        </Text>
      }
      actions={
        <Button
          label={t('adminAbuse.lines.change')}
          size="small"
          disabled={why !== null}
          reason={why ?? undefined}
          anchor="lines-change"
          onPress={() => {
            setTold(false);
            setOpen(true);
          }}
        />
      }
    >
      <Col gap={0}>
        {isTold ? (
          <Col pad={16}>
            <Note state="fair" title={t('adminAbuse.lines.done')} told anchor="lines-told" />
          </Col>
        ) : null}
        <List label={t('adminAbuse.lines.title')}>
          {rows.map(({ key, name, warns, pauses, sequence }, place) => (
            <ListRow key={key} title={name} last={place === rows.length - 1} anchor={`line-${key}`}>
              <Col gap={2}>
                {[
                  ...(warns === null ? [] : [t('adminAbuse.lines.warns_at', { at: warns })]),
                  ...(sequence === undefined
                    ? []
                    : [t('adminAbuse.lines.sequence', { at: format.number(sequence) })]),
                  ...(pauses === null ? [] : [pauses]),
                ].map((line) => (
                  <Text key={line} size="small" tone="dim">
                    {line}
                  </Text>
                ))}
              </Col>
            </ListRow>
          ))}
        </List>
      </Col>
      {isOpen ? (
        <Drawer
          open
          title={t('adminAbuse.lines.change')}
          width="wide"
          closeLabel={words('answer.close')}
          onClose={() => setOpen(false)}
          anchor="lines-form"
        >
          <LinesForm
            levels={levels}
            onDone={() => {
              setOpen(false);
              setTold(true);
            }}
          />
        </Drawer>
      ) : null}
    </Card>
  );
}

const dotOr = (or: string): string => `, ${or} `;
