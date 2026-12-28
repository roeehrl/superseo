/** The filter in the address, as the questions that it asks of each log. */
import { type AgentTypeKey, agentTypes } from '@superseo/api-contract/manifest/agents';
import type { DataOf, InputOf } from '@superseo/screens/define';
import { z } from 'zod';

export type AuditRow = DataOf<'main', 'org.audit_list'>['items'][number];
export type Activity = NonNullable<DataOf<'main', 'org.audit_list'>['activity']>;
export type AccessList = DataOf<'main', 'org.access_list'>;
/** What both logs take to narrow them to whoever acted. */
type ByActor = Partial<
  Pick<
    InputOf<'main', 'org.access_list'>,
    'caller_kind' | 'caller_kinds' | 'membership_id' | 'login_id' | 'run_id' | 'agent_type'
  >
>;

const hour = 3_600_000;
export const day = 24 * hour;

/** Each range with how long one bar of "Who was at work" is. */
export const ranges = [
  { key: '24h', long: day, bar: hour, words: 'accessLog.range.24h', by: 'accessLog.work.hourly' },
  { key: '7d', long: 7 * day, bar: 6 * hour, words: 'accessLog.range.7d', by: 'accessLog.work.six' },
  { key: '28d', long: 28 * day, bar: day, words: 'accessLog.range.28d', by: 'accessLog.work.daily' },
] as const;
export type Range = (typeof ranges)[number];

/** A range that the page does not have opens as its first one. */
export const rangeOf = (text: string | null): Range => ranges.find(({ key }) => key === text) ?? ranges[0];

export const outcomes = [
  'ok',
  'released',
  'pending_approval',
  'needs_confirm',
  'refused',
  'failed',
] as const satisfies readonly AuditRow['outcome'][];
export const outcomeWords = {
  ok: 'accessLog.outcome.ok',
  released: 'accessLog.outcome.released',
  pending_approval: 'accessLog.outcome.pending_approval',
  needs_confirm: 'accessLog.outcome.needs_confirm',
  refused: 'accessLog.outcome.refused',
  failed: 'accessLog.outcome.failed',
} as const satisfies Record<AuditRow['outcome'], string>;
export const outcomeOf = (text: string | null): AuditRow['outcome'] | null =>
  outcomes.find((one) => one === text) ?? null;

export const callerKinds = [
  'person',
  'person_agent',
  'platform_agent',
  'job',
  'support',
] as const satisfies readonly AuditRow['caller']['kind'][];
export type CallerKind = (typeof callerKinds)[number];
/** What the filter offers. The work that the platform does by itself is that of its agents and of its jobs. */
export const chips = [
  { value: 'person', words: 'accessLog.actor.person', kinds: ['person'] },
  { value: 'platform_agent', words: 'accessLog.actor.platform_agent', kinds: ['platform_agent', 'job'] },
  { value: 'person_agent', words: 'accessLog.actor.person_agent', kinds: ['person_agent'] },
  { value: 'support', words: 'accessLog.actor.support', kinds: ['support'] },
] as const satisfies readonly { value: CallerKind; words: string; kinds: readonly CallerKind[] }[];

export type Actor =
  | { readonly by: 'kind'; readonly value: CallerKind }
  | { readonly by: 'member' | 'login' | 'run'; readonly value: string }
  | { readonly by: 'type'; readonly value: AgentTypeKey | 'custom' };

/** `person`, or one of them: `member:<id>`, `login:<id>`, `type:drafter`, `run:<id>`. */
export function actorOf(text: string | null): Actor | null {
  if (text === null) return null;
  const kind = callerKinds.find((one) => one === text);
  if (kind !== undefined) return { by: 'kind', value: kind };
  const [by, value = ''] = text.split(':');
  if (by === 'type') {
    const type = value === 'custom' ? value : agentTypes.find(({ key }) => key === value)?.key;
    return type === undefined ? null : { by, value: type };
  }
  if ((by === 'member' || by === 'login' || by === 'run') && z.uuid().safeParse(value).success)
    return { by, value };
  return null;
}
export const actorText = ({ by, value }: Actor): string => (by === 'kind' ? value : `${by}:${value}`);

export function byActor(actor: Actor | null): ByActor {
  switch (actor?.by) {
    case undefined:
      return {};
    case 'kind':
      return actor.value === 'platform_agent'
        ? { caller_kinds: ['platform_agent', 'job'] }
        : { caller_kind: actor.value };
    case 'member':
      return { membership_id: actor.value };
    case 'login':
      return { login_id: actor.value };
    case 'run':
      return { run_id: actor.value };
    case 'type':
      return { agent_type: actor.value };
  }
}
