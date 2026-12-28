/**
 * The checks as the pipeline and the worker call them. Chapter 23 sections 2 and 21, chapter 21 section 7.
 *
 *   const guardrails = createGuardrails({ model, machines });
 *   guardrails.check(call, { draft_version_id })       in `draft.save`, after the version is inserted
 *   guardrails.dryRun(call, text)                      `draft.check`
 *   guardrails.runChecks(open, { draft_version_id })   the job `draft.run_checks`
 *
 * What code can tell is said at once, in the transaction of the save. What needs a model is left to the job,
 * which holds no transaction open while a model answers.
 */
import {
  type GuardrailCheckKey,
  guardrailCheckSchema,
  guardrailChecks,
  guardrailFlag,
} from '@superseo/api-contract/manifest/guardrails';
import {
  type CheckResult,
  type GuardrailPort,
  type MachinePort,
  ModelError,
  type ModelPort,
  type PortCall,
  type RecordRef,
} from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { checkAsset, type FramesOf } from './asset.ts';
import { checkFactSheet, factsByCode, reasonOf } from './checks/fact-sheet.ts';
import { checkMechanical } from './checks/mechanical.ts';
import { checkNearDuplicate, comparable, repeatedLines, textToEmbed } from './checks/near-duplicate.ts';
import { checkNeverSay } from './checks/never-say.ts';
import { checkPacing } from './checks/pacing.ts';
import { checkReviewer, loadPlatformLayers, type SystemBlock } from './checks/reviewer.ts';
import { checkRulebook } from './checks/rulebook.ts';
import { checkTextTier } from './checks/text-tier.ts';
import type { AuthorKind, CheckInput } from './input.ts';
import { loadInput, loadSequence, nearTexts, type Subject, subjectOfVersion } from './load.ts';
import { acceptRefused, allAccepted } from './overrides.ts';
import { couldNotRun, type Finding, finding } from './result.ts';
import { type Answered, readAgain, readBrief, type SecondReading } from './second-reader.ts';
import { planRefused } from './sending.ts';
import type { StoredFlag } from './shapes.ts';
import {
  type Call,
  type CheckRow,
  makeRows,
  markStale,
  readRows,
  writeFinding,
  writePending,
} from './store.ts';

export interface GuardrailParts {
  readonly model: ModelPort;
  readonly machines: MachinePort<Trx>;
  /** The pictures to read of an asset. Required: without it no asset would ever pass, and no draft use one. */
  readonly framesOf: FramesOf;
}

type Vector = NonNullable<CheckInput['embedding']>;

/** Opens a transaction as the job, and closes it when `work` is done. */
export type Open = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) => Promise<Result>;

/** A result with what it rested on. */
export interface FullResult extends CheckResult {
  readonly evidence: Readonly<Record<string, unknown>>;
  readonly not_run_reason: string | null;
}

/** What "Check my text" gives: a text that is stored nowhere. */
export interface DryText {
  readonly product_id: string;
  readonly venue_id: string;
  /** The draft it would become a version of, so that it is compared with the suggestion. */
  readonly draft_id?: string | null;
  readonly account_id?: string | null;
  readonly mailbox_id?: string | null;
  readonly lead_person_id?: string | null;
  readonly mail_thread_id?: string | null;
  readonly task_id?: string | null;
  readonly campaign_id?: string | null;
  readonly route?: string | null;
  readonly text_kind?: string | null;
  readonly title?: string;
  readonly answers_url?: string | null;
  readonly body?: string | null;
  readonly fields?: Readonly<Record<string, unknown>> | null;
  readonly change_set?: readonly unknown[] | null;
  readonly language?: string | null;
  readonly facts_used?: readonly unknown[];
  readonly has_disclosure?: boolean | null;
  readonly asset_ids?: readonly string[];
}

export interface SequenceCheck {
  /** The limits that the plan breaks. The preview and the start refuse a sequence that has one. */
  readonly refused: readonly string[];
  readonly lines: FullResult;
  readonly messages: readonly {
    readonly message_id: string;
    readonly enrollment_id: string;
    readonly position: number;
    readonly results: readonly FullResult[];
  }[];
  readonly passes: boolean;
}

export type Changed = { record: RecordRef; product_id: string | null };

export interface Guardrails extends GuardrailPort<Trx> {
  check(call: Call, text: { draft_version_id: string }): Promise<readonly FullResult[]>;
  /** `draft.check`: every check that code makes, and nothing is stored. */
  dryRun(call: Call, text: DryText): Promise<readonly FullResult[]>;
  /** `draft.recheck`, once its handler has put the draft back to `drafting`. */
  recheck(call: Call, text: { draft_version_id: string }): Promise<readonly FullResult[]>;
  /** Pacing as it is now: when a release is asked for, when it is given, and at the moment of sending. */
  recheckPacing(
    call: Call,
    text: { draft_version_id: string },
  ): Promise<FullResult & { readonly next_free_slot: Date | null }>;
  /** `draft.check_override`: one flag, one reason, one person. Answers why it is refused, or what became of it. */
  acceptFlag(
    call: Call,
    asked: { draft_version_id: string; check: GuardrailCheckKey; flag_id: string; reason: string },
  ): Promise<{ refused: string } | { refused: null; overridden: boolean; draft_ready: boolean }>;
  /** `outreach.sequence_preview` and `outreach.sequence_start`: by code, on every message as it will be sent. */
  checkSequence(call: Call, asked: { sequence_id: string }): Promise<SequenceCheck>;
  /** The same with the claims and the Reviewer, for a job. */
  readSequence(open: Open, asked: { sequence_id: string }): Promise<SequenceCheck>;
  /** The job `draft.run_checks`. */
  runChecks(open: Open, payload: { draft_version_id: string }): Promise<void>;
  /** The model's part of the job `release.second_reader`. `answered`: the mail it answers, which is in a file. */
  readAgain(
    open: Open,
    asked: {
      draft_version_id: string;
      /** The scope of the standing approval in one sentence. */
      scope: string;
      answered?: readonly Answered[];
    },
  ): Promise<SecondReading>;
  /** The job `asset.demo_check`. */
  runAssetCheck(open: Open, payload: { asset_id: string }): Promise<void>;
}

const codeChecks: Readonly<Record<string, (input: CheckInput) => Finding>> = {
  text_tier: checkTextTier,
  fact_sheet: (input) => {
    const { flags, evidence } = factsByCode(input);
    return finding('fact_sheet', flags, evidence);
  },
  never_say: checkNeverSay,
  mechanical: checkMechanical,
  rulebook: checkRulebook,
  pacing: checkPacing,
  near_duplicate: checkNearDuplicate,
};

/** One check by code. What could not be read is `not_run`, unless the check fails on what could be. */
function byCode(check: GuardrailCheckKey, input: CheckInput): Finding {
  const run = codeChecks[check];
  if (run === undefined) throw new Error(`${check} is no check of code`);
  const unreadable = input.unreadable[check];
  if (unreadable === undefined) return run(input);
  // The facts and the texts beside it are what these two measure against. Without them, what they find is no
  // finding. Every other check that fails on what could be read fails whatever the rest says.
  if (check !== 'fact_sheet' && check !== 'near_duplicate') {
    const found = run(input);
    if (found.state === 'fail')
      return { ...found, evidence: { ...found.evidence, could_not_read: unreadable } };
  }
  return couldNotRun(check, unreadable);
}

/** The checks that a model finishes. */
const withModel: readonly GuardrailCheckKey[] = ['fact_sheet', 'near_duplicate'];
const firstSeven = guardrailChecks.map(({ key }) => key).filter((key) => key !== 'reviewer');

const resultOf = ({ check, state, flags, evidence, not_run_reason }: Finding): FullResult => ({
  check,
  state,
  flags: flags.map((one) => ({ ...one, can_override: guardrailFlag(one.flag).accepted_by === 'member' })),
  evidence,
  not_run_reason: not_run_reason ?? null,
});

const holdsProse = ({ version }: CheckInput): boolean =>
  version.body !== null || version.fields !== null || version.change_set !== null;

const isOpen = (result: string): boolean =>
  result === 'pending' || result === 'stale' || result === 'not_run';
const lets = (result: string | undefined): boolean =>
  result === 'pass' || result === 'warn' || result === 'overridden';

/** The same for the text itself, which a full cap says nothing about. */
const letsText = (key: GuardrailCheckKey, result: string | undefined): boolean =>
  lets(result) || (key === 'pacing' && result === 'fail');

/** Which checks read which record. */
const readBy: Readonly<Record<string, readonly GuardrailCheckKey[]>> = {
  fact: ['fact_sheet', 'never_say', 'mechanical', 'near_duplicate', 'reviewer'],
  never_say: ['never_say', 'reviewer'],
  // How names are written is a setting of the product or of the organization, so its change names one of them.
  product: ['never_say', 'mechanical', 'reviewer'],
  organization: ['never_say', 'mechanical', 'reviewer'],
  name_rule: ['never_say', 'mechanical', 'reviewer'],
  named_product: ['never_say', 'mechanical', 'reviewer'],
  venue: ['text_tier', 'mechanical', 'rulebook', 'pacing', 'reviewer'],
  org_venue_override: ['text_tier', 'rulebook', 'pacing'],
  account: ['rulebook', 'pacing'],
  lead: ['never_say', 'mechanical'],
  asset: ['mechanical'],
  // One that was discarded is no longer there to be too close to.
  draft: ['near_duplicate'],
};
const changedWords: Readonly<Record<string, string>> = {
  fact: 'A fact changed',
  never_say: 'The never-say list changed',
  product: 'The rules on names changed',
  organization: 'The rules on names changed',
  name_rule: 'The rules on names changed',
  named_product: 'The list of named products changed',
  venue: "The place's entry changed",
  org_venue_override: "Your organization's settings for this place changed",
  account: 'The account changed',
  lead: 'What a customer allows changed',
  asset: 'A file of this text was checked again',
  draft: 'A draft it was close to was discarded',
};

const versionKey = (id: string): string => `draft.run_checks:${id}`;

export function createGuardrails(parts: GuardrailParts): Guardrails {
  const { model, machines } = parts;

  const orgOf = (call: Call): string => {
    if (call.orgId === null) throw new Error('A check works for one organization');
    return call.orgId;
  };
  const load = (call: Call, subject: Subject) =>
    loadInput(call.trx, subject, { orgId: orgOf(call), now: call.clock.now() });
  const queue = (call: Call, versionId: string) =>
    call.enqueue({
      kind: 'draft.run_checks',
      payload: { draft_version_id: versionId },
      key: versionKey(versionId),
    });

  async function subject(call: Call, versionId: string): Promise<Subject> {
    const found = await subjectOfVersion(call.trx, versionId);
    if (found === null) throw new Error(`There is no version ${versionId}`);
    return found;
  }

  async function check(call: Call, { draft_version_id: id }: { draft_version_id: string }) {
    const input = await load(call, await subject(call, id));
    const tier = byCode('text_tier', input);
    // Prose for a Brief only place is stored nowhere: the caller refuses, and the transaction is undone.
    if (tier.flags.some(({ flag }) => flag === 'brief_only_prose')) return [resultOf(tier)];

    await makeRows(call, { id, product_id: input.product.id });
    const rows = await readRows(call, id);
    const results: FullResult[] = [];
    for (const key of firstSeven) {
      const row = rows.get(key);
      if (row === undefined) throw new Error(`${key} has no row`);
      const found = key === 'text_tier' ? tier : byCode(key, input);
      if (withModel.includes(key) && found.state !== 'not_run') {
        // The model can only add a flag, so a check that failed already is known to fail.
        await writePending(call, { ...row, not_run_since: null }, { found });
        if (found.state === 'fail') results.push(resultOf(found));
        continue;
      }
      await writeFinding(call, row, found, input.product.id);
      results.push(resultOf(found));
    }
    const reviewer = rows.get('reviewer');
    if (reviewer !== undefined && reviewer.result !== 'pending') await writePending(call, reviewer);
    await call.trx
      .updateTable('draft_versions')
      .set({ check_state: 'checking', checked_at: null })
      .where('id', '=', id)
      .execute();
    await queue(call, id);
    return results;
  }

  async function dryRun(call: Call, text: DryText) {
    const kinds: Partial<Record<string, AuthorKind>> = {
      person_agent: 'person_agent',
      platform_agent: 'platform_agent',
    };
    const author = kinds[call.caller.kind] ?? 'person';
    const input = await load(call, {
      draft_id: text.draft_id ?? null,
      version_id: null,
      version: null,
      product_id: text.product_id,
      venue_id: text.venue_id,
      account_id: text.account_id ?? null,
      mailbox_id: text.mailbox_id ?? null,
      campaign_id: text.campaign_id ?? null,
      task_id: text.task_id ?? null,
      route: text.route ?? null,
      kind: 'text',
      text_kind: text.text_kind ?? null,
      title: text.title ?? '',
      answers_url: text.answers_url ?? null,
      mail_thread_id: text.mail_thread_id ?? null,
      lead_person_id: text.lead_person_id ?? null,
      link_id: null,
      draft_fields: text.fields ?? null,
      draft_language: text.language ?? null,
      body: text.body ?? null,
      fields: text.fields ?? null,
      change_set: text.change_set ?? null,
      language: text.language ?? null,
      facts_used: text.facts_used ?? [],
      has_disclosure: text.has_disclosure ?? null,
      asset_ids: text.asset_ids ?? [],
      author,
      author_provider: null,
      embedding: null,
    });
    return firstSeven.map((key) => {
      const found = byCode(key, input);
      // "Check my text" is there for a Brief only place above all: the person's words are read and not kept.
      const isOwnWords = author === 'person' && found.flags.some(({ flag }) => flag === 'brief_only_prose');
      const unreadable = input.unreadable[key];
      return resultOf(
        isOwnWords && unreadable !== undefined
          ? couldNotRun(key, unreadable)
          : isOwnWords
            ? finding(key, [], { ...found.evidence, note: 'Your words are checked here and stored nowhere.' })
            : found,
      );
    });
  }

  async function recheck(call: Call, text: { draft_version_id: string }) {
    await call.trx
      .updateTable('guardrail_checks')
      .set({ not_run_since: null, retry_at: null })
      .where('draft_version_id', '=', text.draft_version_id)
      .execute();
    return check(call, text);
  }

  async function recheckPacing(call: Call, { draft_version_id: id }: { draft_version_id: string }) {
    const input = await load(call, await subject(call, id));
    const found = byCode('pacing', input);
    await makeRows(call, { id, product_id: input.product.id });
    const rows = await readRows(call, id);
    const row = rows.get('pacing');
    if (row !== undefined) await writeFinding(call, row, found, input.product.id);
    // A slot came free while the text was still unread: what is open is read now, and nothing waits for a person.
    if (row?.result !== 'pass' && found.state === 'pass' && isOpen(rows.get('reviewer')?.result ?? 'pending'))
      await queue(call, id);
    const next = found.evidence.next_free_slot;
    return { ...resultOf(found), next_free_slot: typeof next === 'string' ? new Date(next) : null };
  }

  /** The state of the version and of its draft, from what stands in the eight rows. */
  async function settle(call: Call, versionId: string, reason: string | null): Promise<void> {
    const rows = await readRows(call, versionId);
    const stands = (key: GuardrailCheckKey) => rows.get(key)?.result;
    const all = guardrailChecks.map(({ key }) => key);
    // No slot today is no fault of the text (23 section 8): the draft shows nothing to fix, and the release step
    // holds it for the next slot.
    const failed = all.filter((key) => key !== 'pacing' && stands(key) === 'fail');
    // A check whose input changed a moment ago is run by the job that the change queued.
    if (
      firstSeven.some(
        (key) => stands(key) === undefined || stands(key) === 'pending' || stands(key) === 'stale',
      )
    )
      return;
    const outcome =
      failed.length > 0 ? 'flagged' : all.some((key) => stands(key) === 'not_run') ? 'not_run' : 'passed';
    if (outcome === 'passed' && !lets(stands('reviewer'))) return;
    const version = await call.trx
      .updateTable('draft_versions')
      .set({ check_state: outcome, checked_at: call.clock.now() })
      .where('id', '=', versionId)
      .returning(['draft_id', 'version'])
      .executeTakeFirstOrThrow();
    const draft = await call.trx
      .selectFrom('drafts as d')
      .where('d.id', '=', version.draft_id)
      .select((eb) => [
        'd.id',
        'd.state',
        eb
          .selectFrom('draft_versions as v')
          .whereRef('v.draft_id', '=', 'd.id')
          .select(({ fn }) => fn.max('v.version').as('newest'))
          .as('newest'),
      ])
      .forUpdate('d')
      .executeTakeFirstOrThrow();
    const isNewest = draft.newest === version.version;
    if (draft.state === 'drafting' && isNewest) {
      await machines.transition(call, {
        table: 'drafts',
        id: draft.id,
        to: outcome === 'passed' ? 'ready' : 'flagged',
      });
      return;
    }
    // A check that could not run has run by now. Flags that a person has to accept are another way out.
    if (draft.state === 'flagged' && isNewest && outcome === 'passed') {
      await machines.transition(call, { table: 'drafts', id: draft.id, to: 'ready' });
      return;
    }
    if (failed.length === 0 || !['ready', 'waiting_approval', 'approved'].includes(draft.state)) return;
    // While a request is open the state is that of its version, and not of a newer one that failed.
    const isBound = draft.state === 'ready' ? isNewest : await hasRequest(call, versionId);
    if (!isBound) return;
    await machines.transition(call, {
      table: 'drafts',
      id: draft.id,
      to: 'stale',
      set: { stale_reason: reason ?? 'What it was checked against changed' },
    });
  }

  async function hasRequest(call: Call, versionId: string): Promise<boolean> {
    const open = await call.trx
      .selectFrom('approvals')
      .where('draft_version_id', '=', versionId)
      .where('state', 'in', ['pending', 'approved'])
      .select('id')
      .executeTakeFirst();
    return open !== undefined;
  }

  /** Takes the checks that are to run. `round` marks them, so that an answer that came too late is dropped. */
  async function take(call: Call, versionId: string) {
    const found = await subjectOfVersion(call.trx, versionId);
    if (found === null || found.draft_id === null) return null;
    const draft = await call.trx
      .selectFrom('drafts')
      .where('id', '=', found.draft_id)
      .select('state')
      .executeTakeFirst();
    if (draft === undefined || draft.state === 'discarded' || draft.state === 'sent') return null;
    await makeRows(call, { id: versionId, product_id: found.product_id });
    const input = await load(call, found);
    const rows = await readRows(call, versionId);
    const held = await call.trx
      .selectFrom('guardrail_checks')
      .where('draft_version_id', '=', versionId)
      .where('result', '=', 'stale')
      .select('stale_reason')
      .executeTakeFirst();
    const round = call.ids.next();
    const open = new Set<GuardrailCheckKey>();
    for (const [key, row] of rows) {
      if (!isOpen(row.result)) continue;
      open.add(key);
      if (key !== 'reviewer' && !withModel.includes(key)) {
        await writeFinding(call, row, byCode(key, input), input.product.id);
        continue;
      }
      await writePending(call, row, { round });
    }
    return { input, subject: found, open, round, reason: held?.stale_reason ?? null };
  }

  /** Stores the answer of a model's check, unless its input changed while the model read. */
  async function store(call: Call, versionId: string, found: Finding, round: string, productId: string) {
    const row = (await readRows(call, versionId)).get(found.check);
    if (row === undefined || row.result !== 'pending' || row.evidence.round !== round) return false;
    await writeFinding(call, row, found, productId);
    return true;
  }

  async function embed(orgId: string, input: CheckInput) {
    const text = textToEmbed(input);
    if (text === '') return { embedding: null, why: null };
    try {
      const { model: maker, vectors } = await model.embed({ org_id: orgId, texts: [text] });
      const [vector] = vectors;
      return vector === undefined || vector.length === 0
        ? { embedding: null, why: 'the model gave no vector' }
        : { embedding: { model: maker, vector }, why: null };
    } catch (error) {
      // Word overlap alone decides then, and the result says so (23 section 21).
      if (!(error instanceof ModelError)) throw error;
      return { embedding: null, why: reasonOf(error) };
    }
  }

  const keepVector = (call: Call, versionId: string, { model: maker, vector }: Vector) =>
    call.trx
      .updateTable('draft_versions')
      .set({ embedding: sql`${`[${vector.join(',')}]`}::vector`, embedding_model: maker })
      .where('id', '=', versionId)
      .execute();

  /**
   * A mail beside every message that this person got. There are few of them and those of a sequence keep no
   * vector, so all are embedded in one call, and one model made them all.
   */
  async function nearMail(
    open: Open,
    versionId: string | null,
    input: CheckInput,
    orgId: string,
  ): Promise<Finding> {
    const own = textToEmbed(input);
    const others = input.others.filter(({ text }) => comparable(input, text).trim() !== '');
    if (own === '' || others.length === 0) return checkNearDuplicate(input);
    try {
      const made = await model.embed({
        org_id: orgId,
        texts: [own, ...others.map(({ text }) => comparable(input, text).trim())],
      });
      const [vector, ...theirs] = made.vectors;
      if (vector === undefined || vector.length === 0 || theirs.length !== others.length)
        throw new ModelError('invalid_output', 'The model gave no vector for a text');
      const embedding = { model: made.model, vector };
      if (versionId !== null) await open((call) => keepVector(call, versionId, embedding));
      return checkNearDuplicate({
        ...input,
        embedding,
        others: others.map((other, at) => ({
          ...other,
          embedding: { model: made.model, vector: theirs[at] ?? [] },
        })),
      });
    } catch (error) {
      if (!(error instanceof ModelError)) throw error;
      const found = checkNearDuplicate(input);
      return { ...found, evidence: { ...found.evidence, no_embedding: reasonOf(error) } };
    }
  }

  async function nearDuplicate(
    open: Open,
    versionId: string,
    input: CheckInput,
    orgId: string,
  ): Promise<Finding> {
    const unreadable = input.unreadable.near_duplicate;
    if (unreadable !== undefined) return couldNotRun('near_duplicate', unreadable);
    if (input.surface === 'mail') return nearMail(open, versionId, input, orgId);
    const isCompared = input.surface === 'post' || input.surface === 'site';
    if (!isCompared || !holdsProse(input)) return checkNearDuplicate(input);
    const made =
      input.embedding === null ? await embed(orgId, input) : { embedding: input.embedding, why: null };
    if (made.embedding === null) {
      const found = checkNearDuplicate(input);
      return {
        ...found,
        evidence: { ...found.evidence, ...(made.why === null ? {} : { no_embedding: made.why }) },
      };
    }
    const { embedding } = made;
    // The texts are looked for again: a vector finds one that says the same in other letters.
    const others = await open(async (call) => {
      await keepVector(call, versionId, embedding);
      return nearTexts(call.trx, {
        now: input.now,
        text: textToEmbed(input),
        draft_id: input.draft.id,
        embedding,
        person_id: null,
        is_mail: false,
        store: null,
      });
    });
    const known = new Set(others.map(({ kind, id }) => `${kind}:${id}`));
    return checkNearDuplicate({
      ...input,
      embedding,
      others: [...others, ...input.others.filter(({ kind, id }) => !known.has(`${kind}:${id}`))],
    });
  }

  async function review(
    input: CheckInput,
    orgId: string,
    platformLayers?: readonly SystemBlock[],
  ): Promise<Finding> {
    if (!holdsProse(input)) return finding('reviewer', [], { note: 'A brief holds no prose to read.' });
    const unreadable = input.unreadable.reviewer;
    return unreadable === undefined
      ? checkReviewer(input, model, orgId, platformLayers)
      : couldNotRun('reviewer', unreadable);
  }

  async function secondReading(
    open: Open,
    { draft_version_id: id, scope, answered = [] }: Parameters<Guardrails['readAgain']>[1],
  ): Promise<SecondReading> {
    const about = await open(async (call) => {
      const of = await subject(call, id);
      const input = await load(call, of);
      const brief = await readBrief(call.trx, { taskId: of.task_id, title: of.title });
      const platformLayers = await loadPlatformLayers(call.trx);
      const reviewed = await call.trx
        .selectFrom('guardrail_checks')
        .select('provider')
        .where('draft_version_id', '=', id)
        .where('check_key', '=', 'reviewer')
        .executeTakeFirst();
      return {
        orgId: orgOf(call),
        input,
        brief: { ...brief, answered: [...brief.answered, ...answered] },
        scope,
        notProvider: of.author_provider ?? reviewed?.provider ?? null,
        platformLayers,
      };
    });
    return readAgain(model, about);
  }

  async function runChecks(
    open: Open,
    { draft_version_id: id }: { draft_version_id: string },
  ): Promise<void> {
    const taken = await open(async (call) => {
      const work = await take(call, id);
      return work === null ? null : { ...work, orgId: orgOf(call) };
    });
    if (taken === null) return;
    const { input, orgId, round, reason } = taken;
    const productId = input.product.id;
    if (taken.open.has('fact_sheet')) {
      const unreadable = input.unreadable.fact_sheet;
      const found =
        unreadable === undefined
          ? await checkFactSheet(input, model, orgId)
          : couldNotRun('fact_sheet', unreadable);
      await open((call) => store(call, id, found, round, productId));
    }
    if (taken.open.has('near_duplicate')) {
      const found = await nearDuplicate(open, id, input, orgId);
      await open((call) => store(call, id, found, round, productId));
    }
    // The Reviewer reads only a text in which nothing else was found to be wrong.
    const gate = await open(async (call) => {
      const rows = await readRows(call, id);
      const isClean = firstSeven.every((key) => letsText(key, rows.get(key)?.result));
      const platformLayers = isClean && taken.open.has('reviewer') ? await loadPlatformLayers(call.trx) : [];
      return { isClean, platformLayers };
    });
    if (taken.open.has('reviewer') && gate.isClean) {
      const found = await review(input, orgId, gate.platformLayers);
      await open((call) => store(call, id, found, round, productId));
    }
    await open((call) => settle(call, id, reason));
  }

  /** The versions that wait: the newest of each open draft, and the one that an open request is bound to. */
  async function waiting(call: Call, change: { record: RecordRef | null; product_id: string | null }) {
    const { record, product_id } = change;
    const byRecord =
      record === null
        ? sql`true`
        : record.kind === 'fact'
          ? // One that cites it, one that misses a fact, and one that a person wrote, who cites none.
            sql`(v.facts_used @> ${json([{ fact_id: record.id }])} or v.author_kind <> 'platform_agent'
                or exists (select from guardrail_checks c where c.draft_version_id = v.id
                     and c.check_key in ('fact_sheet', 'mechanical') and c.result in ('fail', 'pending', 'not_run')))`
          : // An override is named by its place: that of a whole site holds in each community of it.
            record.kind === 'venue' || record.kind === 'org_venue_override'
            ? sql`(d.venue_id = ${record.id} or exists (select from venues place join venues entry
                     on entry.network = place.network where place.id = d.venue_id and entry.id = ${record.id}
                       and entry.community is null))`
            : record.kind === 'account'
              ? sql`d.account_id = ${record.id}`
              : record.kind === 'asset'
                ? sql`${record.id} = any(v.asset_ids)`
                : record.kind === 'draft'
                  ? sql`d.id <> ${record.id} and exists (select from guardrail_checks c
                       where c.draft_version_id = v.id and c.check_key = 'near_duplicate'
                         and c.evidence -> 'close' @> ${json([{ kind: 'draft', id: record.id }])})`
                  : sql`true`;
    const { rows } = await sql<{ id: string; draft_id: string; product_id: string }>`
      select v.id, d.id as draft_id, d.product_id
        from drafts d join draft_versions v on v.draft_id = d.id
       where d.org_id = ${orgOf(call)}
         and d.state in ('drafting', 'flagged', 'ready', 'waiting_approval', 'approved', 'stale')
         and (${product_id}::uuid is null or d.product_id = ${product_id})
         and (v.version = (select max(newest.version) from draft_versions newest where newest.draft_id = d.id)
              or exists (select from approvals a where a.draft_version_id = v.id and a.state in ('pending', 'approved')))
         and ${byRecord}
       order by v.id`.execute(call.trx);
    return rows;
  }
  const countDrafts = (rows: readonly { draft_id: string }[]): { drafts: number } => ({
    drafts: new Set(rows.map(({ draft_id }) => draft_id)).size,
  });

  async function sheetChanged(call: Call, change: Changed) {
    const checks = readBy[change.record.kind];
    if (checks === undefined) throw new Error(`No check reads a ${change.record.kind}`);
    const versions = await waiting(call, change);
    for (const version of versions) {
      const rows = await readRows(call, version.id);
      for (const key of checks) {
        const row = rows.get(key);
        // A Reviewer that has not read yet reads the sheet as it is by then.
        if (row !== undefined)
          await markStale(
            call,
            row,
            changedWords[change.record.kind] ?? 'What it rests on changed',
            version.product_id,
          );
      }
      await call.trx
        .updateTable('draft_versions')
        .set({ check_state: 'checking' })
        .where('id', '=', version.id)
        .execute();
      await queue(call, version.id);
    }
    return countDrafts(versions);
  }

  async function acceptFlag(
    call: Call,
    asked: { draft_version_id: string; check: GuardrailCheckKey; flag_id: string; reason: string },
  ) {
    const rows = await readRows(call, asked.draft_version_id);
    const row = rows.get(asked.check);
    const flag = row?.flags.find(({ id }) => id === asked.flag_id);
    if (row === undefined || flag === undefined) return { refused: 'This version has no such flag.' };
    if (row.result !== 'warn' && row.result !== 'fail')
      return { refused: 'This check is not finished, or its flags were accepted already.' };
    const { caller } = call;
    const refused = acceptRefused({
      flag,
      caller: { kind: caller.kind, role: 'role' in caller ? caller.role : null },
      reason: asked.reason,
    });
    if (refused !== null) return { refused };
    if (caller.kind !== 'person' && caller.kind !== 'person_agent')
      throw new Error('Only a person accepts a flag');
    const now = call.clock.now();
    const reason = asked.reason.trim();
    const loginId = caller.kind === 'person_agent' ? caller.loginId : null;
    const flags: StoredFlag[] = row.flags.map((one) =>
      one.id === flag.id
        ? {
            ...one,
            accepted: {
              by: caller.membershipId ?? caller.identityId,
              via_login_id: loginId,
              at: now.toISOString(),
              reason,
            },
          }
        : one,
    );
    const overridden = allAccepted(flags);
    await call.trx
      .updateTable('guardrail_checks')
      .set({
        flags: json(flags as unknown as JsonObject[]),
        ...(overridden
          ? {
              result: 'overridden',
              overridden_at: now,
              overridden_by: caller.membershipId,
              overridden_via_login_id: loginId,
              override_reason: reason,
            }
          : {}),
      })
      .where('id', '=', row.id)
      .execute();
    const version = await call.trx
      .selectFrom('draft_versions as v')
      .innerJoin('drafts as d', 'd.id', 'v.draft_id')
      .where('v.id', '=', asked.draft_version_id)
      .select(['d.id', 'd.state', 'd.product_id'])
      .executeTakeFirstOrThrow();
    // One flag for each event, so that how often a rule is accepted can be counted (23 section 11).
    await call.emit({
      name: 'draft.check_overridden',
      record: { kind: 'guardrail_check', id: row.id },
      product_id: version.product_id,
      state_before: row.result,
      state_after: overridden ? 'overridden' : row.result,
      params: { check: row.check, flag: flag.flag, rule_version: flag.rule.version },
    });
    const after = new Map(rows).set(row.check, { ...row, result: overridden ? 'overridden' : row.result });
    const isReady = guardrailChecks.every(({ key }) => letsText(key, after.get(key)?.result));
    if (isReady) {
      await call.trx
        .updateTable('draft_versions')
        .set({ check_state: 'passed' })
        .where('id', '=', asked.draft_version_id)
        .execute();
      if (version.state === 'flagged')
        await machines.transition(call, { table: 'drafts', id: version.id, to: 'ready' });
    }
    return { refused: null, overridden, draft_ready: isReady && version.state === 'flagged' };
  }

  const linesOf = (texts: Awaited<ReturnType<typeof loadSequence>>): FullResult =>
    resultOf(finding('near_duplicate', repeatedLines(texts.lines), { people: texts.lines.length }));
  const summed = (
    texts: Awaited<ReturnType<typeof loadSequence>>,
    messages: SequenceCheck['messages'],
  ): SequenceCheck => {
    const refused = planRefused(texts.sequence);
    const lines = linesOf(texts);
    const bad = ({ state }: FullResult) => state === 'fail' || state === 'not_run';
    return {
      refused,
      lines,
      messages,
      passes: refused.length === 0 && !bad(lines) && messages.every(({ results }) => !results.some(bad)),
    };
  };
  const loadTexts = (call: Call, sequenceId: string) =>
    loadSequence(call.trx, sequenceId, { orgId: orgOf(call), now: call.clock.now() });

  return {
    check,
    dryRun,
    recheck,
    recheckPacing,
    acceptFlag,
    sheetChanged,
    async waitingDrafts(call, change) {
      return countDrafts(await waiting(call, change));
    },
    async checkSequence(call, { sequence_id }) {
      const texts = await loadTexts(call, sequence_id);
      return summed(
        texts,
        texts.messages.map(({ id, input, ...message }) => ({
          ...message,
          message_id: id,
          results: firstSeven.map((key) => resultOf(byCode(key, input))),
        })),
      );
    },
    async readSequence(open, { sequence_id }) {
      const { texts, orgId } = await open(async (call) => ({
        texts: await loadTexts(call, sequence_id),
        orgId: orgOf(call),
      }));
      const messages: SequenceCheck['messages'][number][] = [];
      for (const { id, input, ...message } of texts.messages) {
        const found: Finding[] = [];
        for (const key of firstSeven)
          found.push(
            key === 'fact_sheet' && input.unreadable.fact_sheet === undefined
              ? await checkFactSheet(input, model, orgId)
              : key === 'near_duplicate' && input.unreadable.near_duplicate === undefined
                ? await nearMail(open, null, input, orgId)
                : byCode(key, input),
          );
        if (found.every(({ state }) => lets(state))) found.push(await review(input, orgId));
        messages.push({ ...message, message_id: id, results: found.map(resultOf) });
      }
      return summed(texts, messages);
    },
    runChecks,
    readAgain: secondReading,

    async runAssetCheck(open, { asset_id }) {
      const product = await checkAsset(open, { asset_id }, { model, framesOf: parts.framesOf });
      if (product === null) return;
      await open(async (call) => {
        await sheetChanged(call, { record: { kind: 'asset', id: asset_id }, product_id: product });
      });
    },
  };
}

/** The rows that a reader may show, in the order of the checks. */
export async function readResults(call: Call, versionId: string): Promise<CheckRow[]> {
  const rows = await readRows(call, versionId);
  return guardrailChecks
    .map(({ key }) => rows.get(guardrailCheckSchema.parse(key)))
    .filter((row) => row !== undefined);
}
