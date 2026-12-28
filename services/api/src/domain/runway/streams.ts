/**
 * The streams of an organization, from its rows. Chapter 28 section 6, chapter 21 section 28.
 *
 * A stream is made of parts: a standing approval, a released sequence, a planned item that needs a yes, and
 * so on. A part goes on until the earliest of what can stop it, or it has stopped and waits for somebody. The
 * stream goes on while one part does, and its date is the earliest end among the parts that go on.
 *
 * What a person does by hand is no stream, and no date moves for it. Nor does one move for a decision that
 * is taken by default.
 */
import { standingKind, standingKindSchema } from '@superseo/api-contract/manifest/standing-kinds';
import { taskKinds } from '@superseo/api-contract/manifest/task-kinds';
import { standingScopes } from '../release/scope.ts';
import { addDays, localTime, momentOf } from '../release/zone.ts';
import { covers, placeAllows } from './covers.ts';
import { moves } from './moves.ts';
import { providerName, streamName } from './names.ts';
import { lastSend } from './sequence.ts';
import type {
  AccountRow,
  BudgetRow,
  DecisionRow,
  End,
  Held,
  Move,
  Rows,
  SequenceRow,
  StandingRow,
  Stream,
  TaskRow,
} from './types.ts';

const day = 86_400_000;

interface Part {
  readonly ends: readonly End[];
  /** It has stopped, or waits. Its ends then say nothing. */
  readonly held: Held | null;
}

interface About {
  readonly product_id: string;
  readonly work: string;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  /** What tells it from another stream of the same work, where no place and no account does. */
  readonly of?: string;
  readonly place?: string | null;
}

interface Building extends About {
  readonly key: string;
  readonly parts: Part[];
}

/** What a part needs in order to leave. */
interface Way {
  readonly product_id: string;
  readonly route: string | null;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly connection_id?: string | null;
  readonly campaign_id: string | null;
  /** Agents work for it, so the model budgets hold it. An approved email is only sent. */
  readonly costs: boolean;
  /** A reading does not leave the organization: the pause of outbound work does not hold it. */
  readonly leaves: boolean;
}

const kindOf = new Map<string, (typeof taskKinds)[number]>(taskKinds.map((kind) => [kind.key, kind]));

const workOfStanding: Readonly<Record<string, string>> = {
  post_api: 'posts',
  reply_api: 'posts',
  browser_post: 'posts',
  review_reply: 'review_replies',
  listing_change: 'listing_changes',
  directory_form: 'directory_submissions',
  email_first: 'email_outreach',
  email_answer: 'email_answers',
};

function workOfTask({ kind, route }: TaskRow): string {
  if (route === 'pull_request') return 'pull_requests';
  const [standing] = kindOf.get(kind)?.standing_kinds ?? [];
  return standing === undefined ? kind : (workOfStanding[standing] ?? kind);
}

type Wants = 'yes' | 'nothing' | null;

/** Whether a planned task is outward work of the platform, and whether it needs a yes. Null: it is not. */
function wants({ kind, route }: TaskRow): Wants {
  if (route === null || route === 'by_hand') return null;
  const release: readonly string[] = kindOf.get(kind)?.release ?? [];
  // The platform opens a pull request on the customer's own repository by itself. The merge holds back
  // nothing but that one fix (chapter 12).
  if (route === 'pull_request') return release.includes('confirm') ? 'nothing' : null;
  return release.includes('person') || release.includes('confirm') ? 'yes' : null;
}

const keyOf = ({ work, venue_id, account_id, mailbox_id, of }: About): string =>
  [work, ...[of, venue_id, account_id ?? mailbox_id].filter((id) => id != null)].join(':');

function aboutStanding(row: StandingRow): About {
  const work = workOfStanding[row.kind] ?? row.kind;
  const isEmail = row.kind === 'email_first' || row.kind === 'email_answer';
  const form = row.kind === 'directory_form' ? standingScopes.directory_form.safeParse(row.scope) : null;
  return {
    product_id: row.product_id,
    work,
    // A mailbox is the place of an email. The rulebook entry of the kind of lead is not one.
    venue_id: isEmail ? null : row.venue_id,
    account_id: row.account_id,
    mailbox_id: row.mailbox_id,
    ...(form?.success === true ? { of: form.data.directory_kind } : {}),
  };
}

/** The key of the stream that a standing approval is a part of. */
export const keyOfStanding = (row: StandingRow): string => keyOf(aboutStanding(row));

export function streamsOf(rows: Rows): Stream[] {
  const { now, time_zone: zone } = rows;
  const products = new Map(rows.products.map((product) => [product.id, product]));
  const building = new Map<string, Building>();

  function add(about: About, ...parts: Part[]): void {
    const key = keyOf(about);
    const at = `${about.product_id}:${key}`;
    const stream = building.get(at) ?? { ...about, key, parts: [] };
    building.set(at, stream);
    stream.parts.push(...parts);
  }

  const held = (why: Held['why'], move: Move, member_id: string | null = null): Held => ({
    why,
    move,
    member_id,
  });

  const dueAt = ({ due_date, due_minutes }: TaskRow): Date =>
    momentOf({ date: due_date, minutes: due_minutes ?? 0 }, zone);

  const today = localTime(now, zone).date;
  const nextMonth = momentOf(
    { date: `${addDays(`${today.slice(0, 7)}-01`, 32).slice(0, 7)}-01`, minutes: 0 },
    zone,
  );

  const holds = (budget: BudgetRow, { product_id, campaign_id }: Way): boolean =>
    budget.subject === 'organization' ||
    (budget.subject === 'product' && budget.product_id === product_id) ||
    (budget.subject === 'campaign' && budget.campaign_id === campaign_id);

  /** A connection as a part needs it: an end that is known, or that it is no use now. */
  function connection(id: string): { ends: End[]; held: Held | null } {
    const row = rows.connections.get(id);
    if (row === undefined) return { ends: [], held: null };
    const name = row.label === '' ? providerName(row.provider) : row.label;
    // One that was taken away is not mended: another is made.
    const again = row.state === 'removed' ? moves.connect(name) : moves.reconnect(id, name);
    if (row.switched_off)
      return { ends: [], held: held('connection_paused', moves.askSupport(), row.owner_id) };
    if (row.state === 'paused') {
      return { ends: [], held: held('connection_paused', moves.resumeConnection(id, name), row.owner_id) };
    }
    if (!['healthy', 'degraded'].includes(row.state) || (row.ends_at !== null && row.ends_at <= now)) {
      return { ends: [], held: held('connection_lost', again, row.owner_id) };
    }
    return {
      ends: row.ends_at === null ? [] : [{ why: 'sign_in_lapses', at: row.ends_at, move: again }],
      held: null,
    };
  }

  /** The sign-in of an account in the browser. */
  function signIn(account: AccountRow): { ends: End[]; held: Held | null } {
    if (account.signs_in_itself) return { ends: [], held: null };
    const again = moves.signIn(account.id, account.handle);
    const where =
      account.runs_on === 'cloud_only'
        ? ['cloud']
        : account.runs_on === 'runner_only'
          ? ['runner']
          : ['cloud', 'runner'];
    const good = account.profiles.filter(
      ({ place, state, ends_at }) =>
        where.includes(place) && state === 'ready' && (ends_at === null || ends_at > now),
    );
    if (good.length === 0) return { ends: [], held: held('sign_in_lost', again, account.owner_id) };
    // It goes on in whichever place stays signed in the longest.
    const times = good.map(({ ends_at }) => ends_at);
    if (times.includes(null)) return { ends: [], held: null };
    const at = new Date(Math.max(...times.map((time) => time?.getTime() ?? 0)));
    return { ends: [{ why: 'sign_in_lapses', at, move: again }], held: null };
  }

  function part(way: Way, own: readonly End[], stopped: Held | null = null): Part {
    const ends = [...own];
    const stop = stopped ?? wayStops(way, ends);
    return stop === null ? { ends, held: null } : { ends: [], held: stop };
  }

  /** What stops the way out now. What will stop it on a known day is added to `ends`. */
  function wayStops(way: Way, ends: End[]): Held | null {
    const product = products.get(way.product_id);
    if (way.leaves && rows.outbound_paused_by !== null) {
      return held(
        'outbound_paused',
        rows.outbound_paused_by === 'organization' ? moves.resumeOutbound() : moves.askSupport(),
      );
    }
    if (way.route === 'browser' && rows.browser_stopped) return held('outbound_paused', moves.askSupport());
    if (product?.paused === true) {
      return held('product_paused', moves.resumeProduct(product.id, product.name));
    }
    const place = way.venue_id === null ? undefined : rows.places.get(way.venue_id);
    if (place?.paused === true) return held('place_paused', moves.resumePlace(place.id, place.name));

    const account = way.account_id === null ? undefined : rows.accounts.get(way.account_id);
    if (account?.paused === true) {
      return held('account_paused', moves.resumeAccount(account.id, account.handle), account.owner_id);
    }
    const mailbox = way.mailbox_id === null ? undefined : rows.mailboxes.get(way.mailbox_id);
    if (mailbox !== undefined) {
      const { id, address, owner_id, state, consent_ends_at, connection_id } = mailbox;
      if (mailbox.stopped_by_platform) return held('mailbox_paused', moves.askSupport(), owner_id);
      if (state === 'paused' || state === 'paused_itself') {
        return held('mailbox_paused', moves.resumeMailbox(id, address), owner_id);
      }
      if (state === 'checks_failing')
        return held('mailbox_paused', moves.checkMailbox(id, address), owner_id);
      const access = connection_id === null ? undefined : rows.connections.get(connection_id);
      const again =
        access === undefined || access.state === 'removed'
          ? moves.connect(address)
          : moves.reconnect(access.id, address);
      if (!['ramping', 'sending'].includes(state) || (consent_ends_at !== null && consent_ends_at <= now)) {
        return held('connection_lost', again, owner_id);
      }
      if (consent_ends_at !== null) ends.push({ why: 'sign_in_lapses', at: consent_ends_at, move: again });
    }

    const needed =
      way.connection_id ??
      mailbox?.connection_id ??
      (way.route === 'api' ? (account?.connection_id ?? null) : null);
    const access = [
      ...(needed === null ? [] : [connection(needed)]),
      ...(way.route === 'browser' && account !== undefined ? [signIn(account)] : []),
    ];
    for (const { ends: known, held: lost } of access) {
      if (lost !== null) return lost;
      ends.push(...known);
    }

    if (way.costs) {
      for (const budget of rows.budgets.filter((row) => holds(row, way))) {
        const left = budget.amount_micros - budget.spent_micros;
        if (left <= 0) return held('budget_spent', moves.setBudget(budget.id));
        if (budget.per_day_micros <= 0) continue;
        // A month's budget is whole again on the first, so only an end before that stops anything.
        const at = new Date(now.getTime() + (left / budget.per_day_micros) * day);
        if (at < nextMonth) ends.push({ why: 'budget_runs_out', at, move: moves.setBudget(budget.id) });
      }
    }
    return null;
  }

  // Standing approvals: what each allows goes on until it ends, also where nothing is planned by name yet,
  // because a review or a reply that it answers comes from outside.
  const live = rows.standing.filter(
    (row) => products.has(row.product_id) && row.state !== 'proposed' && row.ends_at > now,
  );
  const active = live.filter(({ state, starts_at }) => state === 'active' && (starts_at ?? now) <= now);
  const proposed = rows.standing.filter(({ state }) => state === 'proposed');

  function standingEnds(row: StandingRow): End[] {
    const move = moves.renewStanding(row.id);
    const ends: End[] = [{ why: 'standing_approval_ends', at: row.ends_at, move }];
    const left = row.budget_micros - row.spent_micros;
    if (row.spent_micros > 0 && row.starts_at !== null) {
      // Its pace so far. In its first day one item says nothing of a day's cost, so that day counts whole.
      const days = Math.max(1, (now.getTime() - row.starts_at.getTime()) / day);
      const at = new Date(now.getTime() + Math.max(0, (left / row.spent_micros) * days) * day);
      if (at < row.ends_at) ends.push({ why: 'budget_runs_out', at, move });
    }
    return ends;
  }

  function listingConnection(row: StandingRow): string | null {
    const read =
      row.kind === 'review_reply'
        ? standingScopes.review_reply.safeParse(row.scope)
        : row.kind === 'listing_change'
          ? standingScopes.listing_change.safeParse(row.scope)
          : null;
    const source = read?.success === true ? read.data.listing.product_source_id : null;
    return source === null ? null : (rows.listing_connections.get(source) ?? null);
  }

  /** The active ones that something can leave under today. */
  const open = new Set<string>();

  for (const row of live) {
    // A newer one of the same scope takes over where this one ends.
    const outlived = active.some(
      (other) => other !== row && other.fingerprint === row.fingerprint && other.ends_at > row.ends_at,
    );
    if (outlived) continue;
    const place = row.venue_id === null ? undefined : rows.places.get(row.venue_id);
    let stopped: Held | null = null;
    if (row.state === 'paused') {
      stopped = held('standing_approval_paused', moves.resumeStanding(row.id), row.given_by);
    } else if (place !== undefined && !place.verified) {
      stopped = held('place_unverified', moves.readRules(place.id, place.name));
    } else if (!placeAllows(row, place)) {
      // The place is stricter than what this kind may release, or posting as the person is off.
      const move =
        row.kind === 'browser_post' && place !== undefined && !place.posts_as.has(row.account_id ?? '')
          ? moves.letPost(place.id, place.name)
          : moves.proposeStanding();
      stopped = held('waits_for_yes', move);
    } else if (row.spent_micros >= row.budget_micros) {
      stopped = held('budget_spent', moves.renewStanding(row.id), row.given_by);
    }
    const way: Way = {
      product_id: row.product_id,
      route: row.route,
      venue_id: row.venue_id,
      account_id: row.account_id,
      mailbox_id: row.mailbox_id,
      connection_id: listingConnection(row),
      campaign_id: campaignOf(row),
      costs: true,
      leaves: true,
    };
    const made = part(way, standingEnds(row), stopped);
    if (made.held === null) open.add(row.id);
    add(aboutStanding(row), made);
  }

  /** The proposal that would let a stream go on, if there is one. */
  const proposalFor = (about: About): StandingRow | undefined => {
    const same = (row: StandingRow) => {
      const other = aboutStanding(row);
      return (
        other.product_id === about.product_id &&
        other.work === about.work &&
        other.venue_id === about.venue_id &&
        other.account_id === about.account_id &&
        other.mailbox_id === about.mailbox_id
      );
    };
    return proposed.find(same);
  };

  /** What moves the day on which a stream runs out of approvals. */
  function moveApprovals(about: About, waiting: string | null, hasStanding: boolean, task?: TaskRow): Move {
    const proposal = hasStanding ? proposalFor(about) : undefined;
    if (proposal !== undefined) return moves.giveStanding(proposal.id);
    if (waiting !== null) return moves.approve(waiting);
    if (hasStanding) return moves.proposeStanding();
    return task === undefined ? moves.proposeStanding() : moves.approveTask(task.id);
  }

  const wayOfSequence = (row: SequenceRow): Way => ({
    product_id: row.product_id,
    route: 'api',
    venue_id: null,
    account_id: null,
    mailbox_id: row.mailbox_id,
    campaign_id: row.campaign_id,
    costs: false,
    leaves: true,
  });

  for (const row of rows.sequences) {
    if (!products.has(row.product_id)) continue;
    const about: About = {
      product_id: row.product_id,
      work: 'email_outreach',
      venue_id: null,
      account_id: null,
      mailbox_id: row.mailbox_id,
    };
    const owner = rows.mailboxes.get(row.mailbox_id ?? '')?.owner_id ?? null;
    if (row.state === 'waiting_for_approval') {
      const move = row.approval_id === null ? moves.proposeStanding() : moves.approve(row.approval_id);
      add(about, part(wayOfSequence(row), [], held('waits_for_yes', move, owner)));
      continue;
    }
    if (row.state === 'paused' || row.state === 'paused_itself') {
      const stop = held('sequence_paused', moves.resumeSequence(row.id, row.name), owner);
      add(about, part(wayOfSequence(row), [], stop));
      continue;
    }
    const last = lastSend(row, rows.mailboxes.get(row.mailbox_id ?? ''), now, zone);
    if (last === null) continue;
    // Under a standing approval the next wave starts by itself, so the last email of this one ends nothing.
    const goesOn = active.some(
      (standing) =>
        open.has(standing.id) &&
        standing.kind === 'email_first' &&
        standing.product_id === row.product_id &&
        standing.mailbox_id === row.mailbox_id &&
        campaignOf(standing) === row.campaign_id,
    );
    const next = rows.sequences.find(
      (other) =>
        other.state === 'waiting_for_approval' &&
        other.product_id === row.product_id &&
        other.mailbox_id === row.mailbox_id,
    );
    const hasStanding = row.lead_kind === 'buyer' || row.lead_kind === 'partner';
    const move = moveApprovals(about, next?.approval_id ?? null, hasStanding);
    add(about, part(wayOfSequence(row), goesOn ? [] : [{ why: 'approvals_run_out', at: last, move }]));
  }

  /** A record that the task depends on and that waits for a person. */
  const decisionOf = (task: TaskRow): DecisionRow | undefined =>
    rows.decisions.find(({ kind, id, campaign_ids }) =>
      kind === 'plan_item'
        ? id === task.plan_item_id
        : task.campaign_id !== null && campaign_ids.includes(task.campaign_id),
    );

  // The first item of an account that was never used waits for a yes under any standing approval.
  const firstUse = new Set<string>();
  const inOrder = rows.tasks
    .filter((task) => products.has(task.product_id))
    .sort((a, b) => dueAt(a).getTime() - dueAt(b).getTime() || (a.id < b.id ? -1 : 1));

  for (const task of inOrder) {
    const need = wants(task);
    if (need === null || task.state === 'sending' || task.sequence_id !== null) continue;
    const work = workOfTask(task);
    const kind = kindOf.get(task.kind);
    const isEmail = work === 'email_outreach' || work === 'email_answers';
    const place = task.venue_id === null ? undefined : rows.places.get(task.venue_id);
    const isForm = work === 'directory_submissions';
    const repository =
      task.route === 'pull_request'
        ? (rows.sources.find(
            ({ product_id, connection_id }) =>
              product_id === task.product_id && rows.connections.get(connection_id)?.provider === 'github',
          )?.connection_id ??
          [...rows.connections.values()].find(({ provider }) => provider === 'github')?.id ??
          null)
        : null;
    const about: About = {
      product_id: task.product_id,
      work,
      venue_id: isEmail || isForm || task.route === 'pull_request' ? null : task.venue_id,
      account_id: task.route === 'pull_request' ? null : task.account_id,
      mailbox_id: task.mailbox_id,
      ...(isForm && place?.directory_kind != null ? { of: place.directory_kind } : {}),
    };
    const way: Way = {
      product_id: task.product_id,
      route: task.route,
      venue_id: task.venue_id,
      account_id: task.account_id,
      mailbox_id: task.mailbox_id,
      connection_id: repository,
      campaign_id: task.campaign_id,
      costs: true,
      leaves: true,
    };
    const at = dueAt(task);
    const isDue = at <= now;
    const waiting = task.approval?.state === 'pending' ? task.approval.id : null;

    if (task.approval?.state === 'approved') {
      add(about, part({ ...way, costs: false }, []));
      continue;
    }
    if (task.state === 'needs_person' || waiting !== null) {
      // A pull request that waits for its merge holds back nothing else.
      if (need === 'nothing') continue;
      const stop =
        waiting === null && task.queue_group === 'unblock'
          ? held('handoff_waits', moves.doTask(task.id), task.owner_id)
          : held(
              'waits_for_yes',
              waiting === null ? moves.approveTask(task.id) : moves.approve(waiting),
              task.owner_id,
            );
      add(about, part(way, [], stop));
      continue;
    }

    const decision = decisionOf(task);
    const blocks =
      decision !== undefined
        ? { move: moves.decide(decision.kind, decision.id), owner: null }
        : task.after !== null
          ? { move: moves.doTask(task.after.id), owner: task.after.owner_id }
          : null;
    if (blocks !== null) {
      const { move, owner } = blocks;
      add(
        about,
        isDue
          ? part(way, [], held('decision_waits', move, owner))
          : part(way, [{ why: 'decision_waits', at, move }]),
      );
      continue;
    }
    if (need === 'nothing') {
      add(
        about,
        repository === null
          ? part(way, [], held('connection_lost', moves.connect(providerName('github'))))
          : part(way, []),
      );
      continue;
    }

    const account = task.account_id === null ? undefined : rows.accounts.get(task.account_id);
    const isFirst = account?.never_used === true && !firstUse.has(account.id);
    if (account !== undefined) firstUse.add(account.id);
    // One that is paused stands in the list of what has stopped by itself, and its items wait with it.
    const standing = live.find((row) => covers(row, task, rows));
    if (standing !== undefined && !isFirst) continue;
    const move = moveApprovals(about, null, (kind?.standing_kinds.length ?? 0) > 0 && !isFirst, task);
    add(
      about,
      isDue
        ? part(way, [], held('waits_for_yes', move, task.owner_id))
        : part(way, [{ why: 'approvals_run_out', at, move }]),
    );
  }

  // The readings of the AI engines: the released set, and the sign-in of each account that asks.
  for (const { id: product_id } of rows.products) {
    const sets = rows.prompt_sets.filter((set) => set.product_id === product_id);
    const released = sets.find(({ state }) => state === 'released');
    const newer = sets.find(({ state }) => state === 'waiting_release');
    const set = released ?? newer;
    if (set === undefined) continue;
    const about: About = {
      product_id,
      work: 'answer_samples',
      venue_id: null,
      account_id: null,
      mailbox_id: null,
    };
    const way: Way = {
      product_id,
      route: null,
      venue_id: null,
      account_id: null,
      mailbox_id: null,
      campaign_id: null,
      costs: true,
      leaves: false,
    };
    const renewal = newer ?? set;
    const move = moves.releasePrompts(renewal.id);
    const endsAt = set.ends_on === null ? null : momentOf({ date: set.ends_on, minutes: 0 }, zone);
    if (released === undefined) {
      add(about, part(way, [], held('waits_for_yes', move)));
      continue;
    }
    const waits = newer === undefined ? released.by_agent : newer.waits || newer.by_agent;
    if (waits && endsAt !== null && endsAt <= now) {
      add(about, part(way, [], held('decision_waits', move)));
      continue;
    }
    add(about, part(way, waits && endsAt !== null ? [{ why: 'decision_waits', at: endsAt, move }] : []));
    for (const account of rows.accounts.values()) {
      if (!released.engines.includes(account.network)) continue;
      add(about, part({ ...way, route: 'browser', account_id: account.id }, []));
    }
  }

  // What the numbers are read through is counted where its end is known, and where it is lost already
  // (chapter 15 section 3). One with no known end runs, and says nothing.
  for (const { product_id, connection_id } of rows.sources) {
    if (!products.has(product_id)) continue;
    const { ends, held: lost } = connection(connection_id);
    if (ends.length === 0 && lost === null) continue;
    const row = rows.connections.get(connection_id);
    add(
      {
        product_id,
        work: 'readings',
        venue_id: null,
        account_id: null,
        mailbox_id: null,
        of: connection_id,
        place: row === undefined ? null : row.label === '' ? providerName(row.provider) : row.label,
      },
      { ends, held: lost },
    );
  }

  // Overdue running store experiments whose by-hand read task is still waiting stop listing changes (11 §318-322).
  for (const exp of rows.overdue_experiments) {
    if (!products.has(exp.product_id)) continue;
    add(
      {
        product_id: exp.product_id,
        work: 'listing_changes',
        venue_id: exp.venue_id,
        account_id: null,
        mailbox_id: null,
        of: exp.venue_id === null ? exp.store : undefined,
        place: exp.venue_id === null ? exp.store : undefined,
      },
      {
        ends: [],
        held: held('decision_waits', moves.doTask(exp.task_id), exp.owner_id),
      },
    );
  }

  return finish([...building.values()], rows);
}

function campaignOf(row: StandingRow): string | null {
  const kind = standingKindSchema.safeParse(row.kind);
  if (!kind.success || !standingKind(kind.data).scope.some(({ key }) => key === 'campaign')) return null;
  const { campaign } = row.scope as { campaign?: unknown };
  return typeof campaign === 'string' ? campaign : null;
}

function finish(streams: readonly Building[], rows: Rows): Stream[] {
  const named = streams.map((stream) => {
    const { venue_id, work, of, place } = stream;
    const where = place ?? (venue_id === null ? null : (rows.places.get(venue_id)?.name ?? null));
    const name = work === 'readings' ? `readings from ${where ?? of}` : streamName(work, where);
    return { stream, name };
  });
  const from = ({ account_id, mailbox_id }: Building): string | null =>
    rows.accounts.get(account_id ?? '')?.handle ?? rows.mailboxes.get(mailbox_id ?? '')?.address ?? null;
  const count = new Map<string, number>();
  for (const { stream, name } of named) {
    const same = `${stream.product_id}:${name}`;
    count.set(same, (count.get(same) ?? 0) + 1);
  }
  return named
    .map(({ stream, name }): Stream => {
      const sender = from(stream);
      const twice = (count.get(`${stream.product_id}:${name}`) ?? 0) > 1;
      const running = stream.parts.filter((part) => part.held === null);
      const stopped = new Map(
        stream.parts.flatMap(({ held }) =>
          held === null ? [] : [[`${held.why}:${held.move.record?.id ?? ''}`, held] as const],
        ),
      );
      return {
        key: stream.key,
        work: stream.work,
        name: twice && sender !== null ? `${name} from ${sender}` : name,
        product_id: stream.product_id,
        venue_id: stream.venue_id,
        account_id: stream.account_id,
        mailbox_id: stream.mailbox_id,
        runs: running.length > 0,
        ends: running.flatMap(({ ends }) => ends).sort((a, b) => a.at.getTime() - b.at.getTime()),
        held: [...stopped.values()],
      };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.key < b.key ? -1 : 1));
}
