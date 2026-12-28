/**
 * What a notice is about, read from its record each time it is told: whether it still waits for a person,
 * whose it is, when it ends, how it is called, and which page shows it. Chapter 28 section 8.
 */

import type { NoticeEventName, unnamedNotices } from '@superseo/api-contract/manifest/notices';
import { isProviderKey, provider as providerOf } from '@superseo/api-contract/manifest/providers';
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import type { Trx } from '@superseo/db';
import { type NeedsYes, standsBehind } from './api.ts';
import { listPeople } from './people.ts';
import { dateOf, find, isRecord, type NoticeRow, oneLine, textOf } from './rows.ts';
import { stopKind, streamsOf } from './streams.ts';
import type { Value } from './words/index.ts';

export interface Page {
  readonly name: string;
  readonly params: Readonly<Record<string, string>>;
}

export interface Thing {
  /** Whether a person is still asked to act on it. A notice for information waits for nobody. */
  readonly waits: boolean;
  /** The member it belongs to. */
  readonly owner: string | null;
  /** What the approver rule is asked about. Null: it belongs to its owner whatever the rule says. */
  readonly needs: NeedsYes | null;
  /** When it expires, or is decided without a person. */
  readonly ends_at: Date | null;
  /** For the wording: names, dates and counts, and never a text from outside. */
  readonly values: Readonly<Record<string, Value>>;
  readonly page: Page;
}

/** Which record and which event of it a notice is about. A `NoticeRow` has these fields. */
export type About = Pick<
  NoticeRow,
  'org_id' | 'event' | 'record_kind' | 'record_id' | 'record_key' | 'product_id' | 'ends_at' | 'params'
> & { readonly created_at: Date };

/** Notice events handled by this notifier: seeded `notification_rules` plus manifest `unnamedNotices`. */
export type HandledNoticeEvent = NoticeEventName | (typeof unnamedNotices)[number]['event'];

/** The states in which the record of a notice waits for a person. An event that is not here waits for nobody. */
export const waitingStates: Readonly<Partial<Record<HandledNoticeEvent, readonly string[]>>> = {
  'standing.paused': ['paused'],
  'standing.proposed': ['proposed'],
  'standing.ending_soon': ['active', 'paused'],
  'mailbox.paused_itself': ['paused_itself'],
  'mailbox.access_lost': ['reconnect_needed'],
  'sequence.paused_itself': ['paused_itself'],
  'handoff.opened': ['open'],
  // The notice of the fourth lapse (once all 3 retries are used) is about the task, which waits after the session is gone.
  'handoff.lapsed': ['needs_person'],
  'connection.lost': ['lost'],
  'webhook.paused_itself': ['paused'],
  'approval.requested': ['pending'],
  'thread.reply_sorted': ['needs_answer'],
  'thread.needs_reading': ['needs_reading'],
  'product.profile_proposed': ['profile_proposed'],
  'plan_item.proposed': ['proposed'],
  'campaign.proposed': ['proposed'],
  'revision.proposed': ['proposed', 'in_discussion'],
  'lesson.proposed': ['proposed', 'waiting_review'],
  'task.needs_person': ['needs_person'],
  'task.send_refused': ['needs_person'],
  'task.due': ['needs_person'],
  'pull_request.opened': ['open'],
  'issue_reply.prepared': ['needs_person'],
  'metric_source.at_risk': ['at_risk'],
};

const anyApprover: NeedsYes = { account_id: null, mailbox_id: null };
const waitsIn = (event: string, state: string): boolean =>
  waitingStates[event as HandledNoticeEvent]?.includes(state) ?? true;

const productOf = async (trx: Trx, id: string | null) => find(trx, 'products', id);

/** The name of a place, with the account that speaks there. */
export async function placeName(
  trx: Trx,
  at: { venue_id: string | null; account_id: string | null; mailbox_id: string | null },
): Promise<{ place: string | null; from: string | null }> {
  const account = await find(trx, 'accounts', at.account_id);
  const mailbox = await find(trx, 'mailboxes', at.mailbox_id);
  const venue = await find(trx, 'venues', at.venue_id ?? account?.venue_id ?? null);
  return { place: venue?.name ?? null, from: mailbox?.address ?? account?.handle ?? null };
}

/** `product` on `place`, or by email from an address. */
function nameOn(product: string | null, place: string | null, address: string | null): string {
  const where = address !== null ? `by email from ${address}` : place === null ? '' : `on ${place}`;
  return oneLine([product ?? '', where].filter((part) => part !== '').join(' '));
}

type Read = (trx: Trx, about: About) => Promise<Thing | null>;

const standing: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'standing_approvals', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const { place, from } = await placeName(trx, row);
  // Another end than the one that was told. Before the notice is made there is none to compare with.
  const renewed =
    about.event === 'standing.ending_soon' &&
    about.ends_at !== null &&
    about.ends_at.getTime() !== row.ends_at.getTime();
  const { count } = await trx
    .selectFrom('approvals')
    .select((e) => e.fn.countAll<string>().as('count'))
    .where('standing_approval_id', '=', row.id)
    .where('state', '=', 'used')
    .executeTakeFirstOrThrow();
  const proposer = await memberName(trx, row.proposed_by);
  return {
    waits: waitsIn(about.event, row.state) && !renewed,
    owner: standsBehind(row) ?? row.proposed_by,
    needs: { ...row, operation: 'standing.give' },
    ends_at: endOfStanding(about.event, row),
    values: {
      name: nameOn(product?.name ?? null, place, row.mailbox_id === null ? null : from),
      product: product?.name,
      place,
      trip: row.trip,
      since: row.paused_at ?? about.created_at,
      until: row.ends_at,
      count: Number(count),
      by: proposer,
    },
    page: { name: 'StandingApprovalDetail', params: { standing: row.id } },
  };
};

/** A proposal is taken back so many days after it was made (21 section 8.1). */
function endOfStanding(event: string, row: { created_at: Date; ends_at: Date }): Date | null {
  if (event === 'standing.ending_soon') return row.ends_at;
  if (event !== 'standing.proposed') return null;
  const taken = row.created_at.getTime() + standingLimits.proposal_ends_after_days * 86_400_000;
  return new Date(Math.min(taken, row.ends_at.getTime()));
}

async function memberName(trx: Trx, id: string | null): Promise<string | null> {
  if (id === null) return null;
  const person = (await listPeople(trx)).find(({ membership_id }) => membership_id === id);
  return person === undefined ? null : oneLine(person.name || person.email);
}

/** What an approval is called: its people and its sequence, its draft, its task, or its operation. */
async function approvalName(
  trx: Trx,
  row: {
    payload: unknown;
    record_kind: string | null;
    record_id: string | null;
    draft_version_id: string | null;
    task_id: string | null;
    operation: string;
  },
): Promise<string> {
  const count = isRecord(row.payload) && Array.isArray(row.payload.people) ? row.payload.people.length : 0;
  if (row.record_kind === 'sequence') {
    const sequence = await find(trx, 'sequences', row.record_id);
    if (sequence !== undefined) {
      const emails = count === 0 ? '' : `${count} first ${count === 1 ? 'email' : 'emails'}, `;
      return oneLine(`${emails}“${sequence.name}”`);
    }
  }
  const version = await find(trx, 'draft_versions', row.draft_version_id);
  const draft = await find(trx, 'drafts', version?.draft_id ?? null);
  if (draft !== undefined && draft.title !== '') return oneLine(`“${draft.title}”`);
  const task = await find(trx, 'tasks', row.task_id);
  if (task !== undefined) return oneLine(`“${task.title}”`);
  const kind = draft?.text_kind ?? row.operation.split('.').at(-1) ?? row.operation;
  return kind.replaceAll('_', ' ');
}

const approval: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'approvals', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const { place, from } = await placeName(trx, row);
  // A later version of an approved prompt set is the one request that a default can release (21 section 8).
  const set = row.record_kind === 'prompt_set' ? await find(trx, 'prompt_sets', row.record_id) : undefined;
  const decided = set !== undefined && set.default_action !== 'wait' && set.answer_by !== null;
  const ends = decided && set?.answer_by != null ? set.answer_by : row.expires_at;
  const under = await find(trx, 'standing_approvals', row.standing_approval_id);
  return {
    waits: waitsIn(about.event, row.state),
    owner: under === undefined ? ownerOfYes(row, await ownerOf(trx, row)) : standsBehind(under),
    needs: { ...row, operation: 'approval.give' },
    ends_at: ends,
    values: {
      name: await approvalName(trx, row),
      product: product?.name,
      place: place ?? from,
      by:
        row.asked_by_kind === 'person' || row.asked_by_kind === 'person_agent'
          ? await memberName(trx, row.asked_by)
          : null,
      cause: row.waits_because,
      decided: decided ? 'yes' : 'no',
      leaves_at: row.leaves_at,
    },
    page: { name: 'ApprovalDetail', params: { approval: row.id } },
  };
};

/** The person whose account or mailbox it leaves from, and otherwise the person who asked for it. */
const ownerOfYes = (row: { asked_by: string | null }, owner: string | null): string | null =>
  owner ?? row.asked_by;

async function ownerOf(
  trx: Trx,
  from: { account_id: string | null; mailbox_id: string | null },
): Promise<string | null> {
  const mailbox = await find(trx, 'mailboxes', from.mailbox_id);
  return mailbox?.owner_member_id ?? (await find(trx, 'accounts', from.account_id))?.owner_id ?? null;
}

const mailbox: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'mailboxes', about.record_id);
  if (row === undefined) return null;
  const isWarning = about.event === 'mailbox.health_warned';
  const paramReason = isRecord(about.params) ? textOf(about.params.reason) : null;
  return {
    waits: isWarning ? row.state !== 'removed' : waitsIn(about.event, row.state),
    owner: row.owner_member_id,
    needs: null,
    ends_at: null,
    values: {
      address: row.address,
      name: row.address,
      since: row.state_changed_at,
      cause: cause(paramReason ?? row.state_reason),
    },
    page: { name: 'Mailboxes', params: { mailbox: row.id } },
  };
};

const cause = (reason: string | null): string =>
  oneLine((reason ?? 'its page names the level').replaceAll('_', ' ').replace(/[.\s]+$/, ''));

const sequence: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'sequences', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  return {
    waits: waitsIn(about.event, row.state),
    owner: (await ownerOf(trx, { account_id: null, mailbox_id: row.mailbox_id })) ?? row.created_by,
    needs: { account_id: null, mailbox_id: row.mailbox_id },
    ends_at: null,
    values: {
      name: oneLine(row.name),
      product: product?.name,
      since: row.state_changed_at,
      cause: cause(row.state_reason),
    },
    page: { name: 'SequenceDetail', params: { sequence: row.id } },
  };
};

const handoff: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'handoffs', about.record_id);
  const session = await find(trx, 'browser_sessions', row?.session_id ?? null);
  if (row === undefined || session === undefined) return null;
  const { place } = await placeName(trx, {
    venue_id: null,
    account_id: session.account_id,
    mailbox_id: null,
  });
  const task = await find(trx, 'tasks', session.task_id);
  const owner = row.assigned_to ?? (await ownerOf(trx, { account_id: session.account_id, mailbox_id: null }));
  return {
    waits: waitsIn(about.event, row.state),
    owner: owner ?? task?.owner_id ?? session.opened_by,
    needs: null,
    ends_at: row.lapses_at,
    values: {
      place: place ?? hostOf(row.origin) ?? 'A site',
      name: place ?? hostOf(row.origin) ?? 'A site',
      reason: row.reason,
      try: Math.min(row.try_number, 3),
      since: row.opened_at,
    },
    page: { name: 'BrowserSession', params: { session: session.id } },
  };
};

const hostOf = (url: string | null): string | null =>
  url !== null && URL.canParse(url) ? new URL(url).hostname : null;

const task: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'tasks', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const { place, from } = await placeName(trx, { ...row, mailbox_id: null });
  const { draft } = (await trx
    .selectFrom('drafts')
    .select('id as draft')
    .where('task_id', '=', row.id)
    .where('kind', '=', 'brief')
    .orderBy('created_at', 'desc')
    .executeTakeFirst()) ?? { draft: null };
  return {
    waits: waitsIn(about.event, row.state),
    owner: row.owner_id ?? (await ownerOf(trx, { account_id: row.account_id, mailbox_id: null })),
    needs: about.event === 'handoff.lapsed' ? null : anyApprover,
    ends_at: about.event === 'handoff.lapsed' ? null : row.window_ends_at,
    values: { name: oneLine(row.title), product: product?.name, place: place ?? from ?? null },
    page: draft === null ? { name: 'Main', params: {} } : { name: 'Brief', params: { draft } },
  };
};

const connection: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'connections', about.record_id);
  if (row === undefined) return null;
  const provider = isProviderKey(row.provider)
    ? providerOf(row.provider).name
    : row.provider.replaceAll('_', ' ');
  return {
    waits: waitsIn(about.event, row.state),
    owner: row.owner_id ?? row.reconnected_by ?? row.connected_by,
    needs: null,
    ends_at: null,
    values: { name: oneLine(row.label || row.external_name || provider), provider, since: row.state_at },
    page: { name: 'Connections', params: { connection: row.id } },
  };
};

const webhook: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'webhooks', about.record_id);
  if (row === undefined) return null;
  const last = await trx
    .selectFrom('webhook_deliveries')
    .select('response_code')
    .where('webhook_id', '=', row.id)
    .orderBy('at', 'desc')
    .executeTakeFirst();
  return {
    waits: waitsIn(about.event, row.state),
    owner: row.made_by,
    needs: null,
    ends_at: null,
    values: {
      place: hostOf(row.url) ?? row.url,
      name: hostOf(row.url) ?? row.url,
      since: row.paused_at,
      code: last?.response_code == null ? null : String(last.response_code),
    },
    page: { name: 'Data', params: { part: 'webhooks' } },
  };
};

const thread: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'mail_threads', about.record_id);
  const lead = await find(trx, 'leads', row?.lead_id ?? null);
  if (row === undefined || lead === undefined) return null;
  const product = await productOf(trx, lead.product_id);
  const person = await find(trx, 'lead_people', row.lead_person_id);
  const last = await lastReply(trx, row.id);
  return {
    waits: waitsIn(about.event, row.state),
    owner: (await ownerOf(trx, { account_id: null, mailbox_id: row.mailbox_id })) ?? lead.owner_member_id,
    needs: { account_id: null, mailbox_id: row.mailbox_id, operation: 'approval.give' },
    ends_at: null,
    values: {
      name: oneLine(person?.name || lead.name),
      product: product?.name,
      kind: last?.reply_detail,
    },
    page: { name: 'Inbox', params: { thread: row.id } },
  };
};

export const lastReply = (trx: Trx, threadId: string) =>
  trx
    .selectFrom('mail_messages')
    .select(['from_address', 'sort_words', 'reply_detail', 'happened_at'])
    .where('thread_id', '=', threadId)
    .where('direction', '=', 'inbound')
    .orderBy('happened_at', 'desc')
    .executeTakeFirst();

const profile: Read = async (trx, about): Promise<Thing | null> => {
  const row = await productOf(trx, about.record_id);
  if (row === undefined) return null;
  return {
    waits: waitsIn(about.event, row.state),
    owner: null,
    needs: anyApprover,
    ends_at: null,
    values: { product: row.name, name: row.name, count: (await openQuestions(trx, row.id)).length },
    page: { name: 'ProductProfile', params: { product: row.key } },
  };
};

/** The questions of the newest profile that nobody has answered. */
export async function openQuestions(trx: Trx, productId: string): Promise<readonly string[]> {
  const row = await trx
    .selectFrom('product_profile')
    .select('questions')
    .where('product_id', '=', productId)
    .orderBy('version', 'desc')
    .executeTakeFirst();
  if (!Array.isArray(row?.questions)) return [];
  return row.questions.flatMap((entry) => {
    const question = isRecord(entry) && entry.answered_at == null ? textOf(entry.question) : null;
    return question === null ? [] : [question];
  });
}

type Decision = {
  readonly state: string;
  readonly answer_by: Date | null;
  readonly default_action: string | null;
};
const decision = (row: Decision, event: string) => ({
  waits: waitsIn(event, row.state),
  needs: anyApprover,
  ends_at: row.default_action === 'wait' ? null : row.answer_by,
});

/** A record that waits for a decision, or that was just decided without a person. */
const decided: Read = async (trx, about): Promise<Thing | null> => {
  const { record_id: id, event } = about;
  const kind = about.record_kind;
  const at = { record: kind, since: about.created_at };
  switch (kind) {
    case 'plan_item': {
      const row = await find(trx, 'plan_items', id);
      const product = await productOf(trx, row?.product_id ?? null);
      if (row === undefined || product === undefined) return null;
      const one = decision(row, event);
      return {
        ...one,
        owner: null,
        values: { ...at, name: oneLine(row.title), product: product.name, decided: isDecided(one) },
        page: { name: 'ProductPlan', params: { product: product.key, item: row.id } },
      };
    }
    case 'campaign': {
      const row = await find(trx, 'campaigns', id);
      const product = await productOf(trx, row?.product_id ?? null);
      if (row === undefined || product === undefined) return null;
      const one = decision(row, event);
      return {
        ...one,
        owner: null,
        values: { ...at, name: oneLine(row.name), product: product.name, decided: isDecided(one) },
        page: { name: 'Campaign', params: { product: product.key, campaign: row.id } },
      };
    }
    case 'audience': {
      const row = await find(trx, 'audiences', id);
      const product = await productOf(trx, row?.product_id ?? null);
      if (row === undefined || product === undefined) return null;
      return {
        ...decision(row, event),
        owner: null,
        values: { ...at, name: oneLine(row.name), product: product.name },
        page: { name: 'Campaign', params: { product: product.key } },
      };
    }
    case 'revision': {
      const row = await find(trx, 'revisions', id);
      const product = await productOf(trx, row?.product_id ?? null);
      if (row === undefined || product === undefined) return null;
      const campaign = await find(trx, 'campaigns', row.campaign_id);
      const one = decision(row, event);
      const name = event === 'revision.proposed' ? (campaign?.name ?? row.subject) : row.subject;
      return {
        ...one,
        owner: null,
        values: { ...at, name: oneLine(name), product: product.name, decided: isDecided(one) },
        page: { name: 'Revision', params: { revision: row.id } },
      };
    }
    case 'org_lesson': {
      const row = await find(trx, 'org_lessons', id);
      if (row === undefined) return null;
      const product = await productOf(trx, row.product_id);
      const one = decision(row, event);
      return {
        ...one,
        owner: null,
        values: { ...at, name: oneLine(row.statement), product: product?.name, decided: isDecided(one) },
        page: { name: 'Lessons', params: { lesson: row.id } },
      };
    }
    case 'prompt_set': {
      const row = await find(trx, 'prompt_sets', id);
      const product = await productOf(trx, row?.product_id ?? null);
      if (row === undefined || product === undefined) return null;
      return {
        ...decision(row, event),
        owner: null,
        values: { ...at, name: String(row.version), product: product.name },
        page: { name: 'AnswerPrompt', params: { product: product.key } },
      };
    }
    case 'product_profile': {
      const product = await productOf(trx, about.product_id);
      if (product === undefined) return null;
      const question = textOf(isRecord(about.params) ? about.params.question : null);
      return {
        waits: true,
        owner: null,
        needs: anyApprover,
        ends_at: null,
        values: { ...at, name: oneLine(question ?? product.name), product: product.name },
        page: { name: 'ProductProfile', params: { product: product.key } },
      };
    }
    default:
      return null;
  }
};
const isDecided = ({ ends_at }: { ends_at: Date | null }): string => (ends_at === null ? 'no' : 'yes');

const pause: Read = async (trx, about): Promise<Thing | null> => {
  const settings = await trx
    .selectFrom('org_settings')
    .select(['outbound_paused', 'outbound_paused_by', 'outbound_paused_at'])
    .where('org_id', '=', about.org_id)
    .executeTakeFirst();
  if (settings === undefined) return null;
  const own = about.record_kind !== 'feature_switch';
  const platform = own ? undefined : await find(trx, 'feature_switches', about.record_id);
  return {
    waits: own ? settings.outbound_paused : (platform?.is_on ?? true),
    owner: null,
    needs: anyApprover,
    ends_at: null,
    values: {
      name: null,
      by: own ? await memberName(trx, settings.outbound_paused_by) : null,
      since: (own ? settings.outbound_paused_at : platform?.set_at) ?? about.created_at,
    },
    page: { name: 'Control', params: {} },
  };
};

const runway: Read = async (trx, about): Promise<Thing | null> => {
  const product = await productOf(trx, about.record_id);
  if (product === undefined) return null;
  const stream = streamsOf(product.streams).find(({ key }) => key === about.record_key);
  const until = stream?.until ?? null;
  // It is told while the date is less than 2 days away. When something moved the date, nothing waits.
  const near = until !== null && until.getTime() - about.created_at.getTime() < 2 * 86_400_000;
  return {
    waits: near || stream?.stopped === true,
    owner: null,
    needs: anyApprover,
    ends_at: until,
    values: {
      name: stream?.name == null ? 'One of its streams' : oneLine(stream.name),
      product: product.name,
      cause: stopKind(stream?.why ?? null),
    },
    page: { name: 'Main', params: { product: product.key } },
  };
};

const budget: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'budgets', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const campaign = await find(trx, 'campaigns', row.campaign_id);
  return {
    waits: true,
    owner: null,
    needs: anyApprover,
    ends_at: null,
    values: {
      subject: row.subject,
      period: row.period,
      name: product?.name ?? (campaign === undefined ? null : oneLine(campaign.name)),
    },
    page: { name: 'Control', params: {} },
  };
};

const placement: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'placements', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const { place } = await placeName(trx, { ...row, mailbox_id: null });
  return {
    waits: row.state === 'live',
    owner: (await ownerOf(trx, { account_id: row.account_id, mailbox_id: null })) ?? row.posted_by,
    needs: anyApprover,
    ends_at: null,
    values: { name: place, place, product: product?.name },
    page: { name: 'Placements', params: { placement: row.id } },
  };
};

const insight: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'insights', about.record_id);
  const product = await productOf(trx, row?.product_id ?? null);
  if (row === undefined || product === undefined) return null;
  return {
    waits: row.state === 'new' || row.state === 'acted',
    owner: null,
    needs: anyApprover,
    ends_at: null,
    values: { name: product.name, product: product.name, confidence: row.confidence },
    page: { name: 'Insights', params: { insight: row.id } },
  };
};

const experiment: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'store_experiments', about.record_id);
  const product = await productOf(trx, row?.product_id ?? null);
  if (row === undefined || product === undefined) return null;
  return {
    waits: true,
    owner: null,
    needs: anyApprover,
    ends_at: null,
    values: { name: product.name, product: product.name, place: row.store.replaceAll('_', ' ') },
    page: { name: 'ProductStores', params: { product: product.key } },
  };
};

const approvalVoid: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'approvals', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const { place, from } = await placeName(trx, row);
  return {
    waits: row.state === 'void',
    owner: ownerOfYes(row, await ownerOf(trx, row)),
    needs: null,
    ends_at: null,
    values: {
      name: await approvalName(trx, row),
      product: product?.name,
      place: place ?? from,
    },
    page: { name: 'ApprovalDetail', params: { approval: row.id } },
  };
};

const taskRefused: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'tasks', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const { place, from } = await placeName(trx, { ...row, mailbox_id: null });
  const latest = await trx
    .selectFrom('approvals')
    .select('refused_reason')
    .where('org_id', '=', row.org_id)
    .where((eb) =>
      row.record_kind === 'approval' && row.record_id !== null
        ? eb.or([eb('task_id', '=', row.id), eb('id', '=', row.record_id)])
        : eb('task_id', '=', row.id),
    )
    .where('refused_reason', 'is not', null)
    .orderBy('refused_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return {
    waits: waitsIn(about.event, row.state),
    owner: row.owner_id ?? (await ownerOf(trx, { account_id: row.account_id, mailbox_id: null })),
    needs: { account_id: row.account_id, mailbox_id: null },
    ends_at: row.window_ends_at,
    values: {
      name: oneLine(row.title),
      product: product?.name,
      place: place ?? from ?? null,
      cause: latest?.refused_reason ?? row.reason,
    },
    page: { name: 'Main', params: {} },
  };
};

const chatQuestion: Read = async (trx, about): Promise<Thing | null> => {
  // `chat_threads` is private (RLS-walled from job callers), so fall back to event metadata when hidden.
  const row = await find(trx, 'chat_threads', about.record_id);
  const params = isRecord(about.params) ? about.params : null;
  const ownerIdentityId = row?.owner_identity_id ?? textOf(params?.owner_identity_id);
  if (row === undefined && ownerIdentityId === null) return null;
  const product = await productOf(trx, row?.product_id ?? about.product_id);
  const owner =
    ownerIdentityId === null
      ? null
      : ((await listPeople(trx)).find(({ identity_id }) => identity_id === ownerIdentityId)?.membership_id ??
        null);
  return {
    waits: row === undefined ? true : row.archived_at === null,
    owner,
    needs: null,
    ends_at: null,
    values: { name: oneLine(row?.title || 'Open question'), product: product?.name },
    page: { name: 'Chats', params: { thread: about.record_id } },
  };
};

const pullRequest: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'placements', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const { place } = await placeName(trx, { ...row, mailbox_id: null });
  const endsAt = row.pr_close_at ?? dateOf(isRecord(about.params) ? about.params.closes_at : null);
  return {
    waits: waitsIn(about.event, row.pr_state ?? ''),
    owner: (await ownerOf(trx, { account_id: row.account_id, mailbox_id: null })) ?? row.posted_by,
    needs: anyApprover,
    ends_at: endsAt,
    values: {
      name: row.pr_number == null ? (place ?? 'A pull request') : `#${row.pr_number}`,
      place,
      product: product?.name,
    },
    page: { name: 'Placements', params: { placement: row.id } },
  };
};

const manualAction: Read = async (trx, about): Promise<Thing | null> => {
  const row = await productOf(trx, about.record_id);
  if (row === undefined) return null;
  return {
    waits: row.state !== 'archived',
    owner: null,
    needs: anyApprover,
    ends_at: null,
    values: { name: row.name, product: row.name },
    page: { name: 'ProductSearch', params: { product: row.key } },
  };
};

const metricSource: Read = async (trx, about): Promise<Thing | null> => {
  const row = await find(trx, 'metric_sources', about.record_id);
  if (row === undefined) return null;
  const product = await productOf(trx, row.product_id);
  const source = row.source.replaceAll('_', ' ');
  return {
    waits: waitsIn(about.event, row.state),
    owner: null,
    needs: anyApprover,
    ends_at: null,
    values: {
      name: oneLine(row.target || source),
      product: product?.name,
      source,
      since: row.state_changed_at,
    },
    page:
      product === undefined
        ? { name: 'Data', params: {} }
        : { name: 'ProductNumbers', params: { product: product.key } },
  };
};

const readers: Readonly<Record<HandledNoticeEvent, Read>> = {
  'standing.paused': standing,
  'standing.proposed': standing,
  'standing.ending_soon': standing,
  'standing.released': approval,
  'approval.requested': approval,
  'approval.void': approvalVoid,
  'mailbox.paused_itself': mailbox,
  'mailbox.health_warned': mailbox,
  'mailbox.access_lost': mailbox,
  'linkedin.comments_check': async (trx, about) => {
    const row = await find(trx, 'placements', about.record_id);
    if (row === undefined) return null;
    const { place } = await placeName(trx, { ...row, mailbox_id: null });
    return {
      waits: row.state === 'recorded' || row.state === 'live',
      owner: (await ownerOf(trx, { account_id: row.account_id, mailbox_id: null })) ?? row.posted_by,
      needs: null,
      ends_at: null,
      values: { title: place ?? 'LinkedIn', name: place ?? 'LinkedIn' },
      page: { name: 'Placements', params: { placement: row.id } },
    };
  },
  'sequence.paused_itself': sequence,
  'handoff.opened': handoff,
  'handoff.lapsed': task,
  'connection.lost': connection,
  'webhook.paused_itself': webhook,
  'pause.started': pause,
  'runway.low': runway,
  'thread.reply_sorted': thread,
  'thread.needs_reading': thread,
  'product.profile_proposed': profile,
  'plan_item.proposed': decided,
  'campaign.proposed': decided,
  'revision.proposed': decided,
  'lesson.proposed': decided,
  'decision.defaulted': decided,
  'task.needs_person': task,
  'task.send_refused': taskRefused,
  'task.due': task,
  'placement.live': placement,
  'insight.saved': insight,
  'experiment.read': experiment,
  'budget.warned': budget,
  'chat.question_asked': chatQuestion,
  'pull_request.opened': pullRequest,
  'issue_reply.prepared': task,
  'search.manual_action': manualAction,
  'metric_source.at_risk': metricSource,
};

export const isNoticeEvent = (event: string): event is HandledNoticeEvent => event in readers;

/** Null when the record is gone. */
export async function readThing(trx: Trx, about: About): Promise<Thing | null> {
  if (!isNoticeEvent(about.event)) return null;
  const thing = await readers[about.event](trx, about);
  if (thing === null) return null;
  const { name: organization } = await trx
    .selectFrom('organizations')
    .select('name')
    .where('id', '=', about.org_id)
    .executeTakeFirstOrThrow();
  return {
    ...thing,
    values: { organization, ends_at: thing.ends_at, ...thing.values, since: dateOf(thing.values.since) },
  };
}
