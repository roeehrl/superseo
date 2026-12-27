/** The next eight weeks: when each gate opens, what an item waits for, and how long the world then takes. */
import { useEngine, useWords } from '@superseo/screens/define';
import { dayIn, plusDays } from '@superseo/screens/records';
import { Card, Text, useTheme } from '@superseo/ui';
import { dayMs, type Lane, Lanes } from '@superseo/ui/charts';
import { type Plan, useItemWords } from './plan.ts';

const weeks = 8;
/** A drawing of more is no drawing: the list under it has every item. */
const mostLanes = 12;

const timeOf = (day: string) => Date.parse(`${day}T00:00:00.000Z`);
const order = { proposed: 0, disputed: 1, accepted: 2, running: 3, done: 4, withdrawn: 5 } as const;

/** The Monday of the week that a day is in. */
const mondayOf = (day: string): string => plusDays(day, -((new Date(timeOf(day)).getUTCDay() + 6) % 7));

export function Gates({ plan }: { plan: Plan }) {
  const { t, format } = useWords();
  const { clock, platform } = useEngine();
  const { width } = useTheme();
  const { gate, lead } = useItemWords();
  const today = dayIn(clock.now().getTime(), platform.device.timeZone);
  const first = mondayOf(today);
  const from = timeOf(first);
  const to = from + weeks * 7 * dayMs;
  const now = timeOf(today);
  const ahead = plan.items
    .filter(({ state, gate_state }) => {
      const isOpen =
        state === 'proposed' || state === 'accepted' || state === 'running' || state === 'disputed';
      return isOpen && (gate_state !== 'open' || state === 'proposed');
    })
    .toSorted((one, other) => order[one.state] - order[other.state]);
  const shown = ahead.slice(0, mostLanes);

  const lanes = shown.map((item): Lane => {
    const { gate_state, blocked_until, lead_time_days } = item;
    const opens = blocked_until === null ? now : Math.max(now, timeOf(blocked_until));
    const isAsked = gate_state === 'blocked_on';
    const ends = lead_time_days === null ? null : opens + lead_time_days * dayMs;
    return {
      id: item.id,
      name: item.title,
      detail: gate(item),
      pieces: [
        ...(opens > now
          ? [
              {
                from: now,
                to: opens,
                tone: 'quiet' as const,
                kind: 'dashed' as const,
                label: t('productPlan.gates.waits', { day: format.day(blocked_until ?? today) }),
              },
            ]
          : []),
        ...(ends === null || opens >= to
          ? []
          : [
              {
                from: opens,
                to: Math.min(ends, to),
                // Before a person answered nobody knows when it begins.
                tone: isAsked ? ('ours' as const) : ('ink' as const),
                kind: isAsked ? ('open' as const) : ('bar' as const),
                label: t(isAsked ? 'productPlan.gates.lead_after' : 'productPlan.gates.lead', {
                  time: lead(lead_time_days),
                }),
              },
            ]),
      ],
      events:
        gate_state === 'open' || opens >= to
          ? []
          : [
              {
                id: item.id,
                at: opens,
                tone: isAsked ? ('ours' as const) : ('ink' as const),
                kind: 'diamond' as const,
                label: gate(item),
              },
            ],
    };
  });
  if (shown.length === 0) return null;
  const asked = shown.filter(({ gate_state }) => gate_state === 'blocked_on').length;
  const dated = shown.filter(({ gate_state }) => gate_state === 'blocked_until').length;
  return (
    <Card
      title={t('productPlan.gates.title')}
      level={2}
      anchor="gates"
      footer={
        <Text size="small" tone="dim">
          {[
            t('productPlan.gates.about'),
            ...(ahead.length > shown.length
              ? [t('productPlan.gates.more', { count: ahead.length - shown.length })]
              : []),
          ].join(' ')}
        </Text>
      }
    >
      <Lanes
        label={t('productPlan.gates.label', {
          count: shown.length,
          from: format.day(first),
          to: format.day(plusDays(first, weeks * 7 - 1)),
          asked: format.number(asked),
          dated: format.number(dated),
        })}
        from={from}
        to={to}
        ticks={Array.from({ length: weeks }, (_, week) => ({
          at: from + week * 7 * dayMs,
          label: format.day(plusDays(first, week * 7)),
        }))}
        rules={[{ at: now, label: t('productPlan.gates.today'), tone: 'ours' }]}
        lanes={lanes}
        legend={[
          { label: t('productPlan.gates.needs_you'), tone: 'ours', mark: 'diamond' },
          { label: t('productPlan.gates.by_day'), tone: 'ink', mark: 'diamond' },
          { label: t('productPlan.gates.lead_time'), tone: 'ink', mark: 'bar' },
          { label: t('productPlan.gates.once'), tone: 'ours', mark: 'open-bar' },
        ]}
        words={{ lane: t('productPlan.item'), what: t('productPlan.gates.what') }}
        survey={{
          from: [
            {
              source: t('productPlan.version', { version: format.number(plan.plan?.version ?? 1) }),
              ...(plan.plan === null ? {} : { date: format.day(plan.plan.made.at) }),
            },
          ],
        }}
        form={width === 'phone' ? 'words' : 'drawing'}
        anchor="gates-drawing"
      />
    </Card>
  );
}
