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
import type { Rule, RunAbout, RunKit, TurnDefinition } from '../../define.ts';
import { findingsOf, passedChecksOf } from '../planner/index.ts';
import { daysFrom, numberOf, type Row, read, readAll, rowOf, rowsOf, textOf } from '../shared.ts';
import { recordedIn } from './captures.ts';
import { hands } from './hands.ts';
import {
  answersByItself,
  ensureStarterExamples,
  planInsideCaps,
  proposeStanding,
  proposeStarterStandings,
} from './standing.ts';

/** A draft goes back to the Drafter so often, and then to the person. */
const mostRounds = 2;
/** The engine that a source of each kind is audited for. Documents are no surface. */
const engineOf: Readonly<Record<string, string>> = {
  site: 'search',
  repository: 'oss',
  store_listing: 'stores',
};
const goesOn = ['queued', 'running', 'waiting'];

const start = (about: RunAbout, agent_type: string, brief: Row, more: Row = {}) => ({
  product_id: about.productId,
  agent_type,
  brief,
  ...more,
});

/** The campaign that a run is started for, where the record belongs to one. */
const campaignOf = (record: Row): Row => {
  const campaign_id = textOf(record, 'campaign_id');
  return campaign_id === null ? {} : { campaign_id };
};

/** An Auditor for each surface and a Researcher for the market, once for each time that planning begins. */
const lookAround: Rule = async (event, about, kit) => {
  const hand = hands(kit);
  const of = { product_id: about.productId };
  const runs = await readAll(kit, 'run.list', { ...of, started_after: event.at });
  if (runs.some(({ agent_type }) => agent_type === 'researcher')) return 'settled';
  const product = (await read(kit, 'product.get', of))?.data ?? null;
  const profile = (await read(kit, 'product.profile_get', of))?.data ?? null;
  const sources = await readAll(kit, 'source.list', of);
  for (const source of sources) {
    const engine = engineOf[String(source.kind)];
    if (engine === undefined || source.read_state === 'failed') continue;
    // It makes the audit that the findings are recorded in. One that runs already is the one we want.
    await hand.call('source.audit_start', { source_id: source.id, engine }, ['state']);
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

/** The supervisor's own note of the sources that came in while a Learner read others. It is one note, kept up to date. */
const waitsForLearner = 'Sources that wait until the Learner is done:';
const idPattern = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
/** So many ids a note has room for. */
const mostWaiting = 90;

async function waitingSources(about: RunAbout, kit: RunKit) {
  const notes = await readAll(kit, 'agent.note_list', { product_id: about.productId });
  const note = notes.find(({ body }) => typeof body === 'string' && body.startsWith(waitsForLearner)) ?? null;
  const ids: readonly string[] = textOf(note, 'body')?.match(idPattern) ?? [];
  return {
    ids,
    async keep(left: readonly string[]): Promise<void> {
      if (left.length === ids.length && left.every((id) => ids.includes(id))) return;
      const note_id = textOf(note, 'note_id');
      await kit.call('agent.note_save', {
        ...(note_id === null ? { product_id: about.productId } : { note_id }),
        body: `${waitsForLearner} ${left.length === 0 ? 'none' : left.slice(-mostWaiting).join(', ')}.`,
      });
    },
  };
}

/**
 * A source that nobody read yet is read by the Learner. One Learner works on a product at a time: while it reads
 * other sources the new one is noted, and `readWhatWaits` takes it up. The source itself does not tell: a repository
 * that was changed looks like one that was never read, and one that could not be read looks the same.
 */
const learnSource: Rule = async (event, about, kit) => {
  const { id } = event.record;
  const sources = await readAll(kit, 'source.list', { product_id: about.productId });
  if (sources.find((source) => source.id === id)?.read_state !== 'pending') return 'settled';
  const answer = await kit.call('product.learn', { product_id: about.productId, source_id: id });
  if (answer.status !== 'refused') return 'settled';
  if (answer.refusal.reason !== 'state') return 'model';
  const waiting = await waitingSources(about, kit);
  await waiting.keep([...waiting.ids.filter((one) => one !== id), id]);
  return 'settled';
};

/** The next source that came in while this Learner read others. Each is tried once, so that a bad one ends it. */
async function readWhatWaits(about: RunAbout, kit: RunKit) {
  const waiting = await waitingSources(about, kit);
  if (waiting.ids.length === 0) return 'settled' as const;
  const sources = await readAll(kit, 'source.list', { product_id: about.productId });
  // One that was removed meanwhile is not read.
  const [next, ...rest] = waiting.ids.filter((one) => sources.some(({ id }) => id === one));
  if (next === undefined) {
    await waiting.keep([]);
    return 'settled' as const;
  }
  const answer = await kit.call('product.learn', { product_id: about.productId, source_id: next });
  // A person started a Learner on something else since. When that one is done it is asked for again.
  await waiting.keep(answer.status === 'refused' ? [next, ...rest] : rest);
  return answer.status === 'refused' && answer.refusal.reason !== 'state'
    ? ('model' as const)
    : ('settled' as const);
}

/** The Planner starts when the last of the audits and the research came back, also where one of them failed. */
const planWhenAllAreBack: Rule = async (event, about, kit) => {
  const ended = (await read(kit, 'run.get', { run_id: event.record.id }))?.data ?? null;
  if (ended?.agent_type === 'learner') return readWhatWaits(about, kit);
  if (ended === null || !['auditor', 'researcher', 'planner'].includes(String(ended.agent_type)))
    return 'settled';
  const of = { product_id: about.productId };
  const product = (await read(kit, 'product.get', of))?.data ?? null;
  const productState = textOf(product, 'state');
  // The first proposed item moves the product to plan_proposed before Planner run.done arrives (08 §2).
  if (ended.agent_type === 'planner') {
    if (ended.state !== 'done') return 'settled';
    if (productState !== 'planning' && productState !== 'plan_proposed') return 'settled';
    await proposeStarterStandings(event, about, kit);
    return 'model';
  }
  if (productState !== 'planning') return 'settled';
  const since = textOf(product, 'state_changed_at');
  const listed = await readAll(kit, 'run.list', {
    ...of,
    ...(since === null ? {} : { started_after: since }),
  });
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
  await hand.call(
    'run.start',
    start(about, 'planner', {
      findings: findingsOf(results),
      passed_checks: passedChecksOf(results),
      today: event.at.slice(0, 10),
    }),
  );
  return hand.verdict;
};

const replan: Rule = async (event, about, kit) => {
  const item = (await read(kit, 'plan.item_get', { item_id: event.record.id }))?.data ?? null;
  const reason = textOf(item, 'dispute_reason') ?? 'No reason was given.';
  const hand = hands(kit);
  await hand.call(
    'run.start',
    start(about, 'planner', { disputed: { item_id: event.record.id, reason }, today: event.at.slice(0, 10) }),
  );
  return hand.verdict;
};

/** The `person` line of a text. Which yes it leaves under is the release step's to say. */
async function askToRelease(draft: Row, kit: RunKit, more: Row = {}) {
  const hand = hands(kit);
  const versions = rowsOf(draft, 'versions');
  const newest = versions.toSorted((a, b) => Number(b.version) - Number(a.version))[0];
  // Its first version is still being written, and nothing can be asked for.
  if (textOf(newest, 'id') === null) return 'model' as const;
  const at = { draft_id: draft.id, draft_version_id: newest?.id, ...more };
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
  const current = rowsOf(draft, 'versions').at(-1) ?? null;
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
  const campaign = campaignOf(draft);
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
  const venueId = textOf(approval, 'venue_id');
  const venue =
    venueId === null ? null : ((await read(kit, 'venue.get', { venue_id: venueId }))?.data ?? null);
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

const returnToWriter: Rule = async (event, about, kit) => {
  const approval = await approvalOf(event.record.id, kit);
  const version = textOf(approval, 'draft_version_id');
  if (approval === null || version === null) return 'model';
  const draft = (await read(kit, 'draft.get', { draft_version_id: version }))?.data ?? null;
  return draft === null
    ? 'model'
    : startWriter(draft, { note: textOf(approval, 'decision_note') ?? '' }, about, kit);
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

/** What had not left was cancelled by this pause or end. Re-request only those rows, then hand off to the model. */
const askAgain: Rule = async (event, about, kit) => {
  const listed = await readAll(kit, 'standing.release_list', {
    standing_approval_id: event.record.id,
    state: 'cancelled',
  });
  const expectedPrefix =
    event.name === 'standing.paused' ? 'Its standing approval was paused:' : 'Its standing approval ended:';
  const rawIds = event.params.cancelled_approval_ids;
  const eventIds = Array.isArray(rawIds)
    ? new Set(rawIds.filter((id): id is string => typeof id === 'string' && id !== ''))
    : null;
  const eventAtMs = Date.parse(event.at);
  const eventReason = textOf(event.params, 'reason');
  const cancelledByThisEvent = (item: Row): boolean => {
    const itemId = textOf(item, 'id');
    if (eventIds !== null) return itemId !== null && eventIds.has(itemId);
    const cancelled = rowOf(item, 'cancelled');
    if (cancelled === null) return false;
    const reason = textOf(cancelled, 'reason') ?? '';
    if (!reason.startsWith(expectedPrefix)) return false;
    if (eventReason !== null && reason !== `${expectedPrefix} ${eventReason}`) return false;
    const cancelledAt = textOf(cancelled, 'at');
    if (cancelledAt === null || !Number.isFinite(eventAtMs)) return false;
    const cancelledAtMs = Date.parse(cancelledAt);
    return Number.isFinite(cancelledAtMs) && Math.abs(cancelledAtMs - eventAtMs) <= 5_000;
  };
  const refusals: string[] = [];
  const callChecked = async (
    operation: 'outreach.sequence_start' | 'thread.reply_send' | 'outreach.note_send' | 'approval.request',
    input: Row,
    label: string,
  ) => {
    const answer = await kit.call(operation, input);
    if (answer.status === 'refused') {
      const detail = answer.refusal.next?.text ?? '';
      refusals.push(
        `${operation} (${label}): ${answer.refusal.reason}${detail === '' ? '' : ` - ${detail}`}`,
      );
    }
  };
  for (const item of listed.filter(cancelledByThisEvent)) {
    const { draft_version_id, account_id = null, route = null } = item;
    const record = rowOf(item, 'record');
    const itemId = textOf(item, 'id') ?? String(draft_version_id ?? record?.id ?? 'item');
    if (record?.kind === 'sequence') {
      await callChecked('outreach.sequence_start', { sequence_id: record.id }, itemId);
    } else if (draft_version_id == null) {
    } else if (record?.kind === 'mail_thread') {
      await callChecked('thread.reply_send', { thread_id: record.id, draft_version_id }, itemId);
    } else if (record?.kind === 'lead_person') {
      await callChecked('outreach.note_send', { draft_version_id }, itemId);
    } else {
      const venue_id = textOf(item, 'venue_id');
      await callChecked(
        'approval.request',
        {
          draft_version_id,
          ...(venue_id === null ? {} : { venue_id }),
          account_id,
          route,
        },
        itemId,
      );
    }
  }
  if (refusals.length > 0) {
    await kit.call('agent.note_save', {
      product_id: about.productId,
      body: `Re-requesting items after ${event.name} on ${event.record.id} had refusal(s): ${refusals.join('; ')}`.slice(
        0,
        2_000,
      ),
    });
  }
  return 'model';
};

/** Tasks made from the record are cancelled, and with each its open request. */
const takeBack: Rule = async (event, about, kit) => {
  const { kind, id } = event.record;
  const by = kind === 'plan_item' ? { plan_item_id: id } : kind === 'campaign' ? { campaign_id: id } : null;
  // A revision changed a campaign, which has to go back to what it was. The other records leave nothing to undo.
  if (by === null) return kind === 'revision' ? 'model' : 'settled';
  const tasks = await readAll(kit, 'task.list', { product_id: about.productId, ...by });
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
        { mode: 'write', ...campaignOf(thread) },
      ),
    );
  const task = (kind: string, title: string, why: string) =>
    hand.call('task.create', {
      product_id: about.productId,
      kind,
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
    if (message.is_complaint === true || message.is_hostile === true) return;
    if (await answersByItself(detail, about, kit)) await answer();
  };
  if (kind === 'interested') {
    if (detail === 'names_terms')
      await task(
        'outreach.offer',
        'Decide on the terms',
        'The reply names a price or terms. No answer is drafted before you decide.',
      );
    else if (detail === 'already_done')
      await task('outreach.outcome', 'Record the outcome', 'The reply says that it is done already.');
    else if (detail === 'refers_someone')
      await (colleague === null
        ? task('outreach.outcome', 'Add the person they named', 'The reply refers us to someone.')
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
        'outreach.challenge',
        'Show that a person writes',
        'Their mail system asks the sender to prove that they are a person.',
      );
    if (detail === 'left_or_new_address' && colleague !== null) await newLead();
  }
  return hand.verdict;
};

const endItsStanding: Rule = async (event, about, kit) => {
  const standing = await readAll(kit, 'standing.list', {
    product_id: about.productId,
    states: ['active', 'paused', 'proposed'],
  });
  const hand = hands(kit);
  for (const row of standing) {
    if (row.campaign_id !== event.record.id) continue;
    await hand.call('standing.end', { standing_approval_id: row.id, reason: 'Its campaign ended.' });
  }
  return hand.verdict;
};

/** The Analyst answers the objection from the evidence. The revision that rests on the insight waits. */
const answerObjection: Rule = async (event, about, kit) => {
  const id = event.record.id;
  const insight = (await read(kit, 'insight.get', { insight_id: id }))?.data ?? null;
  const reading = rowOf(insight, 'reading');
  const [from, to] = [textOf(reading, 'block_start'), textOf(reading, 'block_end')];
  const window = from === null || to === null ? undefined : { from, to };
  const campaign_id = textOf(insight, 'campaign_id');
  // The Analyst holds no list of these two, and an insight may rest on either.
  const of = { product_id: about.productId };
  const looked = await readAll(kit, 'metric.check_list', {
    ...of,
    results: ['fired', 'did_not_fire'],
    ...(window ?? { from: daysFrom(event.at, -28).slice(0, 10), to: event.at.slice(0, 10) }),
  });
  const read_tests = await readAll(kit, 'store.experiment_list', { ...of, state: ['read', 'applied'] });
  const day = (at: unknown) => String(at).slice(0, 10);
  const checks = looked
    .filter(({ checked_at }) => typeof checked_at === 'string')
    .map(({ id, check, description, result, checked_at }) => ({
      id,
      what: `${check}: ${description}`.slice(0, 1_000),
      result: result === 'fired' ? 'it happened' : 'it did not happen',
      on: day(checked_at),
    }));
  const tests = read_tests
    .filter(({ read_after }) => typeof read_after === 'string' && read_after <= event.at.slice(0, 10))
    .map((test) => {
      const result = rowOf(test, 'result');
      const range = rowOf(result, 'difference_percent');
      return {
        id: test.id,
        what: `${test.store}, ${test.locale}: the ${test.element}`,
        result: `${textOf(result, 'verdict') ?? 'no verdict'}${range === null ? '' : `, a difference of ${range.low}% to ${range.high}%`}`,
        on: day(test.read_after),
      };
    });
  const hand = hands(kit);
  await hand.call(
    'run.start',
    start(about, 'analyst', {
      disputed_insight_id: id,
      ...(campaign_id === null ? {} : { campaign_id }),
      ...(window === undefined ? {} : { window }),
      checks: checks.slice(0, 50),
      tests: tests.slice(0, 50),
    }),
  );
  return hand.verdict;
};

/**
 * The pictures and videos of a recorded scene become assets. The Operator's run cannot do it: its broker stores the
 * last files as the session closes, so they are there when the session is over and not when the run is. Each file is
 * stored as it is made, so a session that was stopped or failed leaves good ones too.
 */
const keepCaptures: Rule = async (event, about, kit) => {
  const { files } = await recordedIn(event.record.id, about, kit);
  const hand = hands(kit);
  for (const { file_id, state } of files) {
    // One that is an asset already is saved as the same asset again.
    if (state === 'ready')
      await hand.call('asset.save', {
        product_id: about.productId,
        content: { file_id, made_how: 'captured' },
      });
  }
  // What did not come is told on the plan, and somebody has to decide whether the scene is recorded again.
  return files.every(({ state }) => state === 'ready') ? hand.verdict : 'model';
};

const learn: Rule = async (_event, about, kit) => {
  const hand = hands(kit);
  await hand.call('product.learn', { product_id: about.productId });
  return hand.verdict;
};
const byModel: Rule = async () => 'model';

const planChangingWords = /\b(?:plan|surface|channel|audience|venue|route|campaign|scope|discard)\b/i;

/** Starts the Planner when an accepted revision discards a campaign or changes plan-level scope (08 §2). */
const revisionAccepted: Rule = async (event, about, kit) => {
  const revision = (await read(kit, 'revision.get', { revision_id: event.record.id }))?.data ?? null;
  if (revision !== null) {
    const diff = rowOf(revision, 'diff');
    const entries = [...rowsOf(diff, 'added'), ...rowsOf(diff, 'removed'), ...rowsOf(diff, 'changed')];
    const changesPlan =
      revision.discards_campaign === true ||
      entries.some((entry) => planChangingWords.test(textOf(entry, 'what') ?? ''));
    if (changesPlan) {
      const subject = textOf(revision, 'subject') ?? 'campaign';
      const reasoning = textOf(revision, 'reasoning') ?? '';
      const summary = `Revision ${event.record.id} (${subject})${reasoning === '' ? '' : `: ${reasoning.slice(0, 300)}`}`;
      await hands(kit).call(
        'run.start',
        start(about, 'planner', { revision: summary, today: event.at.slice(0, 10) }),
      );
    }
  }
  return 'model';
};

export const rules: TurnDefinition['rules'] = {
  'product.registered': learn,
  'source.add': learnSource,
  'source.update': learnSource,
  'product.profile_confirmed': lookAround,
  // Nobody confirmed the profile for five days: the work goes on, and no fact is confirmed by it.
  'product.planning_started': lookAround,
  'run.done': planWhenAllAreBack,
  'run.failed': planWhenAllAreBack,
  'run.stopped': planWhenAllAreBack,
  'run.stopped_budget': planWhenAllAreBack,
  'plan_item.accepted': byModel,
  'plan_item.disputed': replan,
  'insight.disputed': answerObjection,
  'session.finished': keepCaptures,
  'session.stopped': keepCaptures,
  'session.failed': keepCaptures,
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
  'revision.accepted': revisionAccepted,
};

/**
 * Forms, enrolls, previews, and starts the next wave of an active `email_first` standing approval once its
 * prior wave has started its last person (14 §6.7, §9, §17).
 */
async function formNextEmailWaves(about: RunAbout, kit: RunKit): Promise<void> {
  if (about.productId === null) return;
  const of = { product_id: about.productId };
  const activeEmailFirst = (
    await readAll(kit, 'standing.list', { ...of, kinds: ['email_first'], states: ['active'] })
  ).filter((one) => one.state === 'active' && one.kind === 'email_first');
  for (const standing of activeEmailFirst) {
    const scope = rowOf(standing, 'scope');
    const campaignId = textOf(scope, 'campaign_id');
    const leadKind = textOf(scope, 'lead_kind');
    const mailboxId = textOf(standing, 'mailbox_id');
    if (campaignId === null || (leadKind !== 'buyer' && leadKind !== 'partner')) continue;
    const sequences = (
      await readAll(kit, 'outreach.sequence_list', { ...of, campaign_id: campaignId })
    ).filter(
      (one) =>
        textOf(one, 'lead_kind') === leadKind &&
        (mailboxId === null || textOf(rowOf(one, 'mailbox'), 'id') === mailboxId),
    );
    const hasPendingOrIncomplete = sequences.some((one) => {
      const state = textOf(one, 'state');
      if (state === 'draft' || state === 'waiting_for_approval') return true;
      if (state !== 'running') return false;
      const people = rowOf(one, 'people');
      const all = numberOf(people, 'all') ?? 0;
      const writtenTo = numberOf(people, 'written_to') ?? 0;
      return all === 0 || writtenTo < all;
    });
    if (hasPendingOrIncomplete) continue;
    const prior = sequences
      .filter((one) => {
        const people = rowOf(one, 'people');
        const all = numberOf(people, 'all') ?? 0;
        const writtenTo = numberOf(people, 'written_to') ?? 0;
        return all > 0 && writtenTo >= all;
      })
      .toSorted((a, b) =>
        (textOf(rowOf(b, 'created'), 'at') ?? '').localeCompare(textOf(rowOf(a, 'created'), 'at') ?? ''),
      )[0];
    const priorId = textOf(prior, 'id');
    if (priorId === null) continue;
    const priorDetail = (await read(kit, 'outreach.sequence_get', { sequence_id: priorId }))?.data ?? null;
    const stepTexts = rowsOf(priorDetail, 'step_texts');
    if (stepTexts.length === 0) continue;
    const audienceId = textOf(rowOf(scope, 'audience_rule'), 'audience_id');
    const caps = rowOf(standing, 'caps');
    const waveLimit = Math.max(1, Math.min(50, numberOf(caps, 'per_week') ?? 50));
    const leads = (
      await readAll(kit, 'lead.list', {
        ...of,
        campaign_id: campaignId,
        kinds: [leadKind],
        stages: ['qualified'],
      })
    )
      .filter((lead) => {
        if (textOf(lead, 'stage') !== 'qualified') return false;
        if (textOf(lead, 'snoozed_until') !== null) return false;
        if (audienceId !== null) {
          const leadAudienceId = textOf(rowOf(lead, 'audience'), 'id');
          if (leadAudienceId !== null && leadAudienceId !== audienceId) return false;
        }
        return true;
      })
      .slice(0, waveLimit);
    if (leads.length === 0) continue;
    const optOutLine = textOf(priorDetail, 'opt_out_line');
    const made = await kit.call(
      'outreach.sequence_create',
      {
        ...of,
        campaign_id: campaignId,
        lead_kind: leadKind,
        ...(mailboxId === null ? {} : { mailbox_id: mailboxId }),
        ...(optOutLine === null ? {} : { opt_out_line: optOutLine }),
        language: textOf(priorDetail, 'language') ?? 'en',
        facts_used: rowsOf(priorDetail, 'facts_used'),
        claims_left_out: rowsOf(priorDetail, 'claims_left_out'),
        note: `Next wave formed from standing approval ${textOf(standing, 'id') ?? ''}.`,
        steps: stepTexts.map((step, index) => ({
          position: numberOf(step, 'position') ?? index + 1,
          subject: textOf(step, 'subject'),
          body: textOf(step, 'body') ?? '',
          wait_days: numberOf(step, 'wait_days') ?? 0,
        })),
        run_id: about.runId,
      },
      { mayRefuse: true },
    );
    if (made.status !== 'ok') continue;
    const sequenceId = textOf(made.data as Row, 'id');
    if (sequenceId === null) continue;
    const enrolled = await kit.call(
      'outreach.sequence_enroll',
      {
        sequence_id: sequenceId,
        people: leads.flatMap((lead) => {
          const leadId = textOf(lead, 'id');
          return leadId === null ? [] : [{ lead_id: leadId }];
        }),
      },
      { mayRefuse: true },
    );
    if (enrolled.status !== 'ok' || (numberOf(enrolled.data as Row, 'people_in_it') ?? 0) === 0) continue;
    const preview = (await read(kit, 'outreach.sequence_preview', { sequence_id: sequenceId }))?.data ?? null;
    if (preview?.may_start !== true) continue;
    const fingerprint = textOf(preview, 'fingerprint');
    await kit.call(
      'outreach.sequence_start',
      {
        sequence_id: sequenceId,
        ...(fingerprint === null ? {} : { fingerprint }),
      },
      { mayRefuse: true },
    );
  }
}

/**
 * Before the daily turn asks its model: where the Orchestrator lowered the product's share, what may leave by
 * itself is made as much stricter. The line refuses anything looser. Also finishes starter example drafts once
 * tasks exist and forms the next `email_first` wave once the prior wave has started its last person.
 */
export const daily = async (_schedule: string, about: RunAbout, kit: RunKit) => {
  const of = { product_id: about.productId };
  const agent =
    rowsOf((await read(kit, 'agent.list', of))?.data).find(({ kind }) => kind === 'supervisor') ?? null;
  const share = rowsOf(agent, 'directives').find(({ kind }) => kind === 'budget_share');
  const payload = rowOf(share, 'payload');
  const [now, before] = [numberOf(payload, 'share'), numberOf(payload, 'previous_share')];
  if (share !== undefined && now !== null && before !== null && before > 0 && now < before) {
    const setAt = Date.parse(String(share.created_at));
    for (const row of await readAll(kit, 'standing.list', { ...of, states: ['active'] })) {
      // Once for one directive.
      if (Date.parse(textOf(row, 'tightened_at') ?? textOf(row, 'given_at') ?? '') >= setAt) continue;
      const caps = rowOf(row, 'caps');
      const nextCaps: Record<string, number> = {};
      for (const name of ['per_day', 'per_week'] as const) {
        const held = numberOf(caps, name);
        if (held !== null) nextCaps[name] = Math.max(1, Math.floor((held * now) / before));
      }
      if (Object.keys(nextCaps).length === 0) continue;
      await kit.call('standing.tighten', {
        standing_approval_id: row.id,
        caps: nextCaps,
        reason: "The product's share of the budget was lowered.",
      });
    }
  }
  await ensureStarterExamples(about, kit);
  await formNextEmailWaves(about, kit);
  return 'model' as const;
};
