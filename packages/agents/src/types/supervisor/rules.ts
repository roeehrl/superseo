/**
 * What a supervisor does on each event with no model. The table of chapter 22 section 3, with the actions of
 * chapter 14 section 8.2 for a sorted reply. `model` hands the event to `supervisor.step`: where the table says
 * so, and where a call was refused, because a refusal names a next step that takes judgement.
 *
 * Not in the table, because nothing is left to do: `decision.defaulted` comes with the record's own event, which
 * is acted on as a person's yes. `task.not_posted` stops nothing, and the daily turn plans around it.
 * `thread.needs_reading` waits for the person who picks the kind. An expired request was closed by its job.
 */
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { Rule, RunAbout, RunKit, TurnDefinition, TurnEvent } from '../../define.ts';
import { findingsOf } from '../planner/index.ts';
import { daysFrom, isRow, numberOf, type Row, read, rowOf, rowsOf, textOf } from '../shared.ts';

/** A draft goes back to the Drafter so often, and then to the person. */
const mostRounds = 2;
/** The engine that a source of each kind is audited for. Documents are no surface. */
const engineOf: Readonly<Record<string, string>> = {
  site: 'search',
  repository: 'oss',
  store_listing: 'stores',
};
const goesOn = ['queued', 'running', 'waiting'];

/** Makes the calls of one rule and remembers whether one was refused. */
function hands(kit: RunKit) {
  let refused = false;
  return {
    async call(operation: MainOperationName, input: Row): Promise<Row> {
      const answer = await kit.call(operation, input);
      if (answer.status === 'refused') refused = true;
      return answer.status === 'ok' && isRow(answer.data) ? answer.data : {};
    },
    get verdict() {
      return refused ? ('model' as const) : ('settled' as const);
    },
  };
}

const start = (about: RunAbout, agent_type: string, brief: Row, more: Row = {}) => ({
  product_id: about.productId,
  agent_type,
  brief,
  ...more,
});

/** An Auditor for each surface and a Researcher for the market, once for each time that planning begins. */
const lookAround: Rule = async (event, about, kit) => {
  const hand = hands(kit);
  const of = { product_id: about.productId };
  const runs = rowsOf((await read(kit, 'run.list', { ...of, started_after: event.at }))?.data);
  if (runs.some(({ agent_type }) => agent_type === 'researcher')) return 'settled';
  const product = (await read(kit, 'product.get', of))?.data ?? null;
  const profile = (await read(kit, 'product.profile_get', of))?.data ?? null;
  const sources = rowsOf((await read(kit, 'source.list', of))?.data);
  for (const source of sources) {
    const engine = engineOf[String(source.kind)];
    if (engine === undefined || source.read_state === 'failed') continue;
    await hand.call('run.start', start(about, 'auditor', { source_id: source.id, engine }));
  }
  const line = textOf(profile, 'one_line') ?? textOf(product, 'name') ?? 'this product';
  const type = textOf(product, 'type');
  await hand.call(
    'run.start',
    start(about, 'researcher', {
      question: `Who looks for this, where do they ask, what do they use now, and what do they say is missing? The product: ${line}`,
      kind: 'market',
      product: line,
      ...(type === null ? {} : { product_type: type }),
    }),
  );
  return hand.verdict;
};

/** The Planner starts when the last of the audits and the research came back, also where one of them failed. */
const planWhenAllAreBack: Rule = async (event, about, kit) => {
  const ended = (await read(kit, 'run.get', { run_id: event.record.id }))?.data ?? null;
  if (ended === null || !['auditor', 'researcher'].includes(String(ended.agent_type))) return 'settled';
  const of = { product_id: about.productId };
  const product = (await read(kit, 'product.get', of))?.data ?? null;
  if (textOf(product, 'state') !== 'planning') return 'settled';
  const since = textOf(product, 'state_changed_at');
  const listed = rowsOf(
    (await read(kit, 'run.list', { ...of, ...(since === null ? {} : { started_after: since }) }))?.data,
  );
  const runs = listed.filter(({ agent_type }) =>
    ['auditor', 'researcher', 'planner'].includes(String(agent_type)),
  );
  // A Planner of this round is at work or was, or another surface is still being read.
  if (runs.some(({ agent_type, state }) => agent_type === 'planner' || goesOn.includes(String(state))))
    return 'settled';
  const results: unknown[] = [];
  for (const run of runs) {
    if (run.state !== 'done') continue;
    const whole = run.id === ended.id ? ended : (await read(kit, 'run.get', { run_id: run.id }))?.data;
    results.push(whole?.result);
  }
  const hand = hands(kit);
  await hand.call('run.start', start(about, 'planner', { findings: findingsOf(results) }));
  return hand.verdict;
};

const replan: Rule = async (event, about, kit) => {
  const item = (await read(kit, 'plan.item_get', { item_id: event.record.id }))?.data ?? null;
  const reason = textOf(item, 'dispute_reason') ?? 'No reason was given.';
  const hand = hands(kit);
  await hand.call('run.start', start(about, 'planner', { disputed: { item_id: event.record.id, reason } }));
  return hand.verdict;
};

/** The `person` line of a text. Which yes it leaves under is the release step's to say. */
async function askToRelease(draft: Row, kit: RunKit, more: Row = {}) {
  const hand = hands(kit);
  const versions = rowsOf(draft, 'versions');
  const newest =
    versions.toSorted((a, b) => Number(b.version) - Number(a.version))[0] ?? rowOf(draft, 'current_version');
  const at = { draft_id: draft.id, draft_version_id: newest?.id ?? null, ...more };
  const thread_id = textOf(draft, 'mail_thread_id');
  if (thread_id !== null) await hand.call('thread.reply_send', { thread_id, ...at });
  else if (textOf(draft, 'lead_person_id') !== null) await hand.call('outreach.note_send', at);
  else if (textOf(draft, 'route') !== 'by_hand' && draft.kind !== 'brief') {
    await hand.call('approval.request', {
      ...at,
      account_id: draft.account_id ?? null,
      route: draft.route ?? null,
    });
  }
  return hand.verdict;
}

const releaseReady: Rule = async (event, _about, kit) => {
  const draft = (await read(kit, 'draft.get', { draft_id: event.record.id }))?.data ?? null;
  return draft === null ? 'model' : askToRelease(draft, kit);
};

/** Back to the writer with what was found, at most twice. Then the person reads it with the notes. */
const writeAgain: Rule = async (event, about, kit) => {
  const draft = (await read(kit, 'draft.get', { draft_id: event.record.id }))?.data ?? null;
  if (draft === null) return 'model';
  const current = rowOf(draft, 'current_version') ?? rowsOf(draft, 'versions').at(-1) ?? null;
  // What a person or their coding agent wrote is theirs to change.
  if (textOf(current, 'author_kind') !== null && current?.author_kind !== 'platform_agent') return 'settled';
  // The versions say it too, so that a count nobody kept cannot send a draft round for ever.
  const sentBack = rowsOf(draft, 'versions').filter(
    ({ author_kind, check_state }) => author_kind === 'platform_agent' && check_state === 'flagged',
  ).length;
  if (Math.max(numberOf(draft, 'review_rounds') ?? 0, sentBack) > mostRounds)
    return askToRelease(draft, kit, { waits_because: 'check' });
  const problems = rowsOf(current, 'checks').flatMap((check) =>
    rowsOf(check, 'problems').map((problem) => ({
      words: textOf(problem, 'words') ?? '',
      rule: textOf(problem, 'rule') ?? textOf(check, 'key') ?? 'A check',
      reason: textOf(problem, 'reason') ?? '',
    })),
  );
  return startWriter(draft, { problems }, about, kit);
};

async function startWriter(draft: Row, more: Row, about: RunAbout, kit: RunKit) {
  const hand = hands(kit);
  const thread_id = textOf(draft, 'mail_thread_id');
  const lead_id = textOf(draft, 'lead_id');
  const campaign = { campaign_id: draft.campaign_id ?? null };
  if (thread_id !== null && lead_id !== null) {
    const { note, problems } = more as {
      note?: string;
      problems?: readonly { words: string; reason: string }[];
    };
    const said = note ?? (problems ?? []).map(({ words, reason }) => `"${words}": ${reason}`).join('\n');
    await hand.call(
      'run.start',
      start(
        about,
        'outreach',
        { writes: 'answer', thread_id, lead_id, note: said },
        { mode: 'write', ...campaign },
      ),
    );
  } else {
    await hand.call(
      'run.start',
      start(about, 'drafter', { task_id: draft.task_id, draft_id: draft.id, ...more }, campaign),
    );
  }
  return hand.verdict;
}

const approvalOf = async (id: unknown, kit: RunKit) =>
  (await read(kit, 'approval.get', { approval_id: id }))?.data ?? null;

/** The sender takes what goes through an API. For the browser an Operator works one session with the exact payload. */
async function sendByRoute(approval: Row, about: RunAbout, kit: RunKit) {
  if (approval.route !== 'browser') return 'settled' as const;
  const hand = hands(kit);
  const at = {
    task_id: approval.task_id ?? null,
    account_id: approval.account_id ?? null,
    venue_id: approval.venue_id ?? null,
  };
  const session = await hand.call('browser.session_open', { product_id: about.productId, ...at });
  if (textOf(session, 'id') === null) return 'model' as const;
  const venue = (await read(kit, 'venue.get', { venue_id: approval.venue_id }))?.data ?? null;
  await hand.call(
    'run.start',
    start(
      about,
      'operator',
      {
        session_id: session.id,
        goal: `The approved text stands at an address of its own on ${textOf(venue, 'name') ?? 'the site of the session'}, posted once by the signed-in account.`,
        ...(at.task_id === null ? {} : { task_id: at.task_id }),
        ...(at.venue_id === null ? {} : { venue_id: at.venue_id }),
        approval_id: approval.id,
        payload: rowOf(approval, 'payload') ?? {},
      },
      { mode: 'signed_in' },
    ),
  );
  return hand.verdict;
}

const sendApproved: Rule = async (event, about, kit) => {
  const approval = await approvalOf(event.record.id, kit);
  if (approval === null) return 'model';
  const sent = await sendByRoute(approval, about, kit);
  await proposeStanding(approval, event, about, kit);
  return sent;
};

const sendReleased: Rule = async (event, about, kit) => {
  const approval = await approvalOf(event.params.approval_id, kit);
  return approval === null ? 'model' : sendByRoute(approval, about, kit);
};

const scopeFields = ['venue_id', 'account_id', 'mailbox_id', 'route', 'campaign_id', 'text_kind'] as const;
const sameScope = (a: Row, b: Row) =>
  a.standing_kind === b.standing_kind && scopeFields.every((name) => (a[name] ?? null) === (b[name] ?? null));

/** Five of one scope approved as they were written in 28 days, and none sent back or edited: ask for a standing yes. */
async function proposeStanding(approval: Row, event: TurnEvent, about: RunAbout, kit: RunKit) {
  // Empty where the text is on none of the eight kinds. A coding agent's text never leaves by itself.
  if (textOf(approval, 'standing_kind') === null || approval.kind !== 'item') return;
  const { propose_window_days, propose_after_approvals, declined_scope_quiet_days, default_days, examples } =
    standingLimits;
  const of = { product_id: about.productId };
  const listed = await read(kit, 'approval.list', {
    ...of,
    decided_after: daysFrom(event.at, -propose_window_days),
    limit: 100,
  });
  const same = rowsOf(listed?.data).filter((one) => sameScope(one, approval));
  const isAsWritten = ({ state, author_kind }: Row) =>
    ['approved', 'used'].includes(String(state)) && (author_kind ?? 'platform_agent') === 'platform_agent';
  const approved = same.filter(isAsWritten);
  if (approved.length < propose_after_approvals || approved.length < same.length) return;
  const quietSince = daysFrom(event.at, -declined_scope_quiet_days);
  const standing = rowsOf((await read(kit, 'standing.list', of))?.data).filter((one) =>
    sameScope({ ...rowOf(one, 'scope'), ...one, standing_kind: one.kind }, approval),
  );
  const holds = ({ state, declined_at }: Row) =>
    ['proposed', 'active', 'paused'].includes(String(state)) ||
    (state === 'declined' && Date.parse(String(declined_at)) > Date.parse(quietSince));
  if (standing.some(holds)) return;
  const scope = {
    ...of,
    kind: approval.standing_kind,
    venue_id: approval.venue_id ?? null,
    account_id: approval.account_id ?? null,
    mailbox_id: approval.mailbox_id ?? null,
    route: approval.route ?? null,
    scope: {
      campaign_id: approval.campaign_id ?? null,
      text_kinds: approval.text_kind == null ? [] : [approval.text_kind],
    },
  };
  const preview = await read(kit, 'standing.preview', scope);
  if (preview === null) return;
  const shown = rowsOf(preview.data, 'examples').slice(0, examples);
  // Nobody can judge a scope without real texts to read.
  if (shown.length < examples) return;
  // A scope that is refused after all stays with a yes for each item. That is no matter for a model.
  await kit.call('standing.propose', {
    ...scope,
    // The pace that the person has said yes to. The operation refuses more than the place allows.
    caps: { per_day: 1, per_week: Math.max(1, Math.ceil(approved.length / 4)) },
    budget_cents: numberOf(preview.data, 'budget_cents') ?? 0,
    ends_at: daysFrom(event.at, default_days),
    examples: shown.map(({ id }) => id),
    reason: `You approved ${approved.length} of these as written in the last ${propose_window_days} days, and changed or sent back none.`,
  });
}

const returnToWriter: Rule = async (event, about, kit) => {
  const approval = await approvalOf(event.record.id, kit);
  const version = textOf(approval, 'draft_version_id');
  if (approval === null || version === null) return 'model';
  const draft = (await read(kit, 'draft.get', { draft_version_id: version }))?.data ?? null;
  return draft === null
    ? 'model'
    : startWriter(draft, { note: textOf(approval, 'decision_note') ?? '' }, about, kit);
};

/** Lays the coming items of the scope on days, so that none waits behind a full cap or comes after the end. */
const planInsideCaps: Rule = async (event, about, kit) => {
  const standing = (await read(kit, 'standing.get', { standing_approval_id: event.record.id }))?.data ?? null;
  const caps = rowOf(standing, 'caps');
  const endsAt = textOf(standing, 'ends_at');
  if (standing === null || endsAt === null) return 'model';
  const perDay = numberOf(caps, 'per_day') ?? 1;
  const perWeek = numberOf(caps, 'per_week') ?? perDay * 7;
  const tasks = rowsOf(
    (await read(kit, 'task.list', { product_id: about.productId, states: ['scheduled'], limit: 100 }))?.data,
  )
    .filter((task) =>
      ['venue_id', 'account_id', 'route'].every((name) => (task[name] ?? null) === (standing[name] ?? null)),
    )
    .toSorted((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
  const hand = hands(kit);
  const taken: string[] = [];
  const dayAfter = (day: string) => daysFrom(`${day}T00:00:00.000Z`, 1).slice(0, 10);
  const lastDay = endsAt.slice(0, 10);
  const today = event.at.slice(0, 10);
  for (const task of tasks) {
    const due = textOf(task, 'due_date')?.slice(0, 10) ?? today;
    let day = [today, due].toSorted().at(-1) ?? today;
    const isFull = (at: string) => {
      const weekBefore = daysFrom(`${at}T00:00:00.000Z`, -7).slice(0, 10);
      return (
        taken.filter((one) => one === at).length >= perDay ||
        taken.filter((one) => one > weekBefore && one <= at).length >= perWeek
      );
    };
    while (isFull(day) && day <= lastDay) day = dayAfter(day);
    // What finds no day before the end keeps its date, and then waits for a yes of its own.
    if (day > lastDay) continue;
    taken.push(day);
    if (day !== due)
      await hand.call('task.update', {
        task_id: task.id,
        due_date: day,
        reason: 'It fits the caps of the standing approval.',
      });
  }
  return hand.verdict;
};

const keepTheNo: Rule = async (event, about, kit) => {
  const standing = (await read(kit, 'standing.get', { standing_approval_id: event.record.id }))?.data ?? null;
  const hand = hands(kit);
  await hand.call('agent.note_save', {
    product_id: about.productId,
    body: `A person declined the standing approval ${event.record.id} (${textOf(standing, 'kind') ?? 'kind unknown'}) on ${event.at.slice(0, 10)}: ${textOf(standing, 'decline_reason') ?? 'no reason given'}. Do not propose this scope before ${daysFrom(event.at, standingLimits.declined_scope_quiet_days).slice(0, 10)}.`,
  });
  return hand.verdict;
};

/** What had not left was cancelled. Each item is asked for again, and then the model plans the other scopes. */
const askAgain: Rule = async (event, _about, kit) => {
  const listed = await read(kit, 'standing.release_list', {
    standing_approval_id: event.record.id,
    state: 'cancelled',
  });
  for (const { draft_version_id, account_id = null, route = null } of rowsOf(listed?.data)) {
    if (draft_version_id != null) await kit.call('approval.request', { draft_version_id, account_id, route });
  }
  return 'model';
};

/** Tasks made from the record are cancelled, and with each its open request. */
const takeBack: Rule = async (event, about, kit) => {
  const { kind, id } = event.record;
  const by = kind === 'plan_item' ? { plan_item_id: id } : kind === 'campaign' ? { campaign_id: id } : null;
  // A revision changed a campaign, which has to go back to what it was. The other records leave nothing to undo.
  if (by === null) return kind === 'revision' ? 'model' : 'settled';
  const tasks = rowsOf(
    (await read(kit, 'task.list', { product_id: about.productId, ...by, limit: 100 }))?.data,
  );
  const hand = hands(kit);
  for (const { id: task_id, state } of tasks) {
    if (['done', 'skipped', 'not_posted', 'cancelled'].includes(String(state))) continue;
    await hand.call('task.cancel', { task_id, reason: 'The decision that it came from was undone.' });
  }
  return hand.verdict;
};

/** Looks at the new placement at once. The job looks again on its own days. */
const startWatching: Rule = async (event, about, kit) => {
  const placement = (await read(kit, 'placement.get', { placement_id: event.record.id }))?.data ?? null;
  const url = textOf(placement, 'url');
  if (url === null) return 'settled';
  const hand = hands(kit);
  const session = await hand.call('browser.session_open', {
    product_id: about.productId,
    task_id: placement?.task_id ?? null,
    account_id: null,
    venue_id: placement?.venue_id ?? null,
  });
  if (textOf(session, 'id') === null) return 'model';
  await hand.call(
    'run.start',
    start(about, 'listener', { placement: { placement_id: event.record.id, url, session_id: session.id } }),
  );
  return hand.verdict;
};

/** The fixed action of each detail of a reply. An opt-out and a bounce were applied when the kind was stored. */
const afterReply: Rule = async (event, about, kit) => {
  const thread = (await read(kit, 'thread.get', { thread_id: event.record.id }))?.data ?? null;
  const message = rowsOf(thread, 'messages').findLast(({ reply_kind }) => reply_kind != null) ?? null;
  const lead_id = textOf(thread, 'lead_id');
  if (thread === null || message === null || lead_id === null) return 'model';
  const kind = textOf(message, 'reply_kind');
  const detail = textOf(message, 'reply_detail');
  const colleague = textOf(message, 'named_colleague');
  const hand = hands(kit);
  const answer = () =>
    hand.call(
      'run.start',
      start(
        about,
        'outreach',
        { writes: 'answer', thread_id: event.record.id, lead_id },
        { mode: 'write', campaign_id: thread.campaign_id ?? null },
      ),
    );
  const task = (title: string, why: string) =>
    hand.call('task.create', {
      product_id: about.productId,
      kind: 'other',
      group: 'unblock',
      title,
      why,
      record: { kind: 'mail_thread', id: event.record.id },
    });
  const newLead = () =>
    hand.call('lead.add', {
      product_id: about.productId,
      campaign_id: thread.campaign_id ?? null,
      source: 'referred',
      referred_from_lead_id: lead_id,
      name: colleague,
    });
  /** A short thanks is written only where a standing approval names this detail: with none, nobody is asked for it. */
  const thanks = async () => {
    const standing = rowsOf(
      (await read(kit, 'standing.list', { product_id: about.productId, states: ['active'] }))?.data,
    );
    const names = (row: Row) => {
      const kinds = rowOf(row, 'scope')?.reply_kinds;
      return row.kind === 'email_answer' && Array.isArray(kinds) && detail !== null && kinds.includes(detail);
    };
    if (standing.some(names) && message.is_complaint !== true && message.is_hostile !== true) await answer();
  };
  if (kind === 'interested') {
    if (detail === 'names_terms')
      await task(
        'Decide on the terms',
        'The reply names a price or terms. No answer is drafted before you decide.',
      );
    else if (detail === 'already_done')
      await task('Record the outcome', 'The reply says that it is done already.');
    else if (detail === 'refers_someone')
      await (colleague === null
        ? task('Add the person they named', 'The reply refers us to someone.')
        : newLead());
    else await answer();
  } else if (kind === 'not_now') {
    if (detail === 'declines' || detail === 'wrong_person') {
      await hand.call('lead.close', {
        lead_id,
        reason: detail === 'declines' ? 'declined' : 'wrong_person',
        note: '',
      });
    } else {
      const until = textOf(message, 'later_date');
      await hand.call('lead.snooze', { lead_id, ...(until === null ? {} : { until }) });
    }
    await thanks();
  } else if (kind === 'out_of_office') {
    if (detail === 'asks_for_proof')
      await task(
        'Show that a person writes',
        'Their mail system asks the sender to prove that they are a person.',
      );
    if (detail === 'left_or_new_address' && colleague !== null) await newLead();
  }
  return hand.verdict;
};

const endItsStanding: Rule = async (event, about, kit) => {
  const standing = rowsOf(
    (
      await read(kit, 'standing.list', {
        product_id: about.productId,
        states: ['active', 'paused', 'proposed'],
      })
    )?.data,
  );
  const hand = hands(kit);
  for (const row of standing) {
    if (rowOf(row, 'scope')?.campaign_id !== event.record.id) continue;
    await hand.call('standing.end', { standing_approval_id: row.id, reason: 'Its campaign ended.' });
  }
  return hand.verdict;
};

const learn: Rule = async (_event, about, kit) => {
  const hand = hands(kit);
  await hand.call('product.learn', { product_id: about.productId });
  return hand.verdict;
};
const byModel: Rule = async () => 'model';

export const rules: TurnDefinition['rules'] = {
  'product.registered': learn,
  'product.profile_confirmed': lookAround,
  // Nobody confirmed the profile for five days: the work goes on, and no fact is confirmed by it.
  'product.planning_started': lookAround,
  'run.done': planWhenAllAreBack,
  'run.failed': planWhenAllAreBack,
  'run.stopped': planWhenAllAreBack,
  'run.stopped_budget': planWhenAllAreBack,
  'plan_item.accepted': byModel,
  'plan_item.disputed': replan,
  'campaign.confirmed': byModel,
  'campaign.finished': endItsStanding,
  'campaign.discarded': endItsStanding,
  'draft.ready': releaseReady,
  'draft.flagged': writeAgain,
  'approval.approved': sendApproved,
  'approval.sent_back': returnToWriter,
  'standing.released': sendReleased,
  'standing.given': planInsideCaps,
  'standing.declined': keepTheNo,
  'standing.paused': askAgain,
  'standing.ended': askAgain,
  'decision.undone': takeBack,
  'placement.recorded': startWatching,
  'thread.reply_sorted': afterReply,
  'revision.accepted': byModel,
};

/**
 * Before the daily turn asks its model: where the Orchestrator lowered the product's share, what may leave by
 * itself is made as much stricter. The line refuses anything looser.
 */
export const daily = async (_schedule: string, about: RunAbout, kit: RunKit) => {
  const of = { product_id: about.productId };
  const agent =
    rowsOf((await read(kit, 'agent.list', of))?.data).find(({ kind }) => kind === 'supervisor') ?? null;
  const share = rowsOf(agent, 'directives').find(({ kind }) => kind === 'budget_share');
  const payload = rowOf(share, 'payload');
  const [now, before] = [numberOf(payload, 'share'), numberOf(payload, 'previous_share')];
  if (share === undefined || now === null || before === null || before <= 0 || now >= before)
    return 'model' as const;
  const setAt = Date.parse(String(share.created_at));
  for (const row of rowsOf((await read(kit, 'standing.list', { ...of, states: ['active'] }))?.data)) {
    // Once for one directive.
    if (Date.parse(textOf(row, 'tightened_at') ?? textOf(row, 'given_at') ?? '') >= setAt) continue;
    const caps = rowOf(row, 'caps');
    const lower = (name: string) => Math.max(1, Math.floor(((numberOf(caps, name) ?? 1) * now) / before));
    await kit.call('standing.tighten', {
      standing_approval_id: row.id,
      caps: { per_day: lower('per_day'), per_week: lower('per_week') },
      reason: "The product's share of the budget was lowered.",
    });
  }
  return 'model' as const;
};
