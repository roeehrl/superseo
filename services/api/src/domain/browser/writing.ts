/**
 * A write in a session: what goes out, whose yes it needs, and doing it once. Chapter 23 section 14, chapter
 * 21 sections 14 and 15, D26 and D60.
 */
import { createHash } from 'node:crypto';
import { type StandingKind, standingKinds } from '@superseo/api-contract/manifest/standing-kinds';
import { refuse } from '@superseo/api-contract/ops';
import type { ReleaseItem, ReleasePayload } from '@superseo/api-contract/ports';
import { isCodeField, isInSignedInScope, isListed, mayOpen } from '@superseo/guardrails/browser';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { nextPlacementCheck } from '../machines/side-fields.ts';
import { addPlacementMechanismChecks } from '../metrics/mechanism-checks.ts';
import { readChecks, stopping, whyStopped } from '../release/checks.ts';
import { deskOf, follow } from '../release/desk.ts';
import { beginSending, type Leave, markRefused, markSent, mayLeave } from '../release/index.ts';
import { payloadHash } from '../release/payload.ts';
import { canBeUsed } from '../stores/assets.ts';
import type { Scene } from './captures.ts';
import { doorOf } from './door.ts';
import { holdForPerson } from './hold.ts';
import { type BrowserPlace, placeOfPage } from './places.ts';
import { askBroker } from './protocol.ts';
import { findSession, type SessionRow } from './records.ts';
import { noteUnknown } from './settling.ts';

/** So long the broker has to fetch a file of a write. */
const linkSeconds = 5 * 60;

/** One asset in one file field. The bytes are named by their hash, so that a yes is for them and no others. */
const writtenFileSchema = z.strictObject({
  field: z.string(),
  asset_id: z.uuid(),
  name: z.string(),
  content_type: z.string(),
  size_bytes: z.int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/** What the person reads and what the broker does, to the character. It names no session: a new one may do it. */
export const writePayloadSchema = z.strictObject({
  address: z.string(),
  account_id: z.uuid().nullable(),
  fields: z.array(z.strictObject({ name: z.string(), value: z.string() })),
  control: z.string().nullable(),
  draft_version_id: z.uuid().nullable(),
  /** The files that go into the page's file fields. Left out where there is none, so that no hash of before changes. */
  files: z.array(writtenFileSchema).min(1).max(20).optional(),
});
export type WritePayload = z.output<typeof writePayloadSchema>;

export interface AskedWrite {
  readonly session_id: string;
  readonly address: string;
  readonly fields: readonly { readonly name: string; readonly value: string }[];
  readonly control: string | null;
  readonly draft_version_id?: string | undefined;
  /** An asset for each file field, by the name or the label of the field. */
  readonly files?: readonly { readonly field: string; readonly asset_id: string }[] | undefined;
}

export interface PreparedWrite {
  readonly session: SessionRow;
  readonly place: BrowserPlace;
  readonly payload: WritePayload;
  /** The page is inside the account that the profile is signed in to. */
  readonly signed_in: boolean;
  /** The approved item that the session was opened to carry out. */
  readonly carries: Carried | null;
}

export interface Carried {
  readonly id: string;
  readonly state: string;
  /** The write is what was approved. */
  readonly is_same: boolean;
  /** Whether a write beside it is a hand-off. Not on a form with no sign-in, which may have more pages. */
  readonly is_strict: boolean;
  /** The key of the write, by which the broker does it once. */
  readonly once: string;
  /** The payload that the yes was given for. */
  readonly approved: ReleasePayload;
}

const textsIn = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(textsIn);
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : [];
};

async function readTexts(ctx: ReadContext, versionId: string) {
  return ctx.trx
    .selectFrom('draft_versions as version')
    .innerJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .select([
      'version.id',
      'version.body',
      'version.fields',
      'version.asset_ids',
      'draft.title',
      'draft.product_id',
      'draft.state',
      'draft.fields as draft_fields',
    ])
    .where('version.org_id', '=', ctx.orgId)
    .where('version.id', '=', versionId)
    .executeTakeFirst();
}
type Texts = NonNullable<Awaited<ReturnType<typeof readTexts>>>;

const heldIn = (version: Texts) =>
  new Set([version.title, ...textsIn([version.body, version.fields, version.draft_fields])]);

/** Whether each file is one that the approved version names. */
const holdsFiles = (approved: readonly string[], { files = [] }: Pick<WritePayload, 'files'>): boolean =>
  files.every(({ asset_id }) => approved.includes(asset_id));

/**
 * The start and the stop of an experiment in the console of a store (chapter 11 section 5.3). They are let out like a
 * post, and leave no placement.
 */
export const experimentOperations = ['store.experiment_start', 'store.experiment_stop'] as const;
export const isExperiment = (operation: string): boolean =>
  (experimentOperations as readonly string[]).includes(operation);

const numbersIn = (value: unknown): number[] => {
  if (typeof value === 'number') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(numbersIn) : [];
};
/** The one press that a stop needs, by the words that the consoles use for it. Any other is a person's. */
const stopsIt = /^(?:stop|end)\b/i;

/**
 * Whether a write does what was approved of an experiment, in the console of its account. Every value stands in the
 * payload, a share also with its sign, and what the variant shows is all there. The payload names no control, so a
 * stop is held to the word on it.
 */
function putsExperiment(
  approved: ApprovedText & { readonly operation: string },
  { place, payload }: Pick<PreparedWrite, 'place' | 'payload'>,
): boolean {
  if (approved.venue_id !== place.id || approved.account_id !== payload.account_id) return false;
  if (payload.draft_version_id !== null && payload.draft_version_id !== approved.draft_version_id)
    return false;
  if (payload.control === null) return false;
  const { variant } = z
    .object({
      variant: z
        .object({ text: z.string().nullable(), assets: z.array(z.object({ id: z.uuid() })) })
        .nullish(),
    })
    .parse(approved.payload);
  const files = payload.files ?? [];
  const pictures = variant?.assets.map(({ id }) => id) ?? [];
  if (!holdsFiles(pictures, payload) || pictures.some((id) => !files.some(({ asset_id }) => asset_id === id)))
    return false;
  const held = new Set([
    ...textsIn(approved.payload),
    ...numbersIn(approved.payload).flatMap((number) => [`${number}`, `${number}%`]),
  ]);
  const values = payload.fields.map(({ value }) => value).filter((value) => value !== '');
  if (!values.every((value) => held.has(value))) return false;
  if (approved.operation === 'store.experiment_stop') return stopsIt.test(payload.control.trim());
  const isWhole = variant?.text == null || values.includes(variant.text);
  return isWhole && values.length + files.length > 0;
}

interface ApprovedText {
  readonly draft_version_id: string | null;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly payload: unknown;
}

/**
 * Whether a write puts exactly the approved text on the page: the item of `approval.request` states a text for
 * one place and one account, and not the names of the fields there (19 section 10, row 9). Every value stands in
 * the approved version or in the payload, to the character, and the body of the text is one of them. Where the
 * payload names an address, it is that page and no other.
 */
async function putsApprovedText(
  ctx: ReadContext,
  approved: ApprovedText,
  { place, payload }: Pick<PreparedWrite, 'place' | 'payload'>,
): Promise<boolean> {
  if (approved.venue_id !== place.id || approved.account_id !== payload.account_id) return false;
  if (payload.draft_version_id !== null && payload.draft_version_id !== approved.draft_version_id)
    return false;
  const stated = approved.payload as Readonly<Record<string, unknown>>;
  if (typeof stated.address === 'string' && stated.address !== payload.address) return false;
  const version =
    approved.draft_version_id === null ? undefined : await readTexts(ctx, approved.draft_version_id);
  const held = new Set([...textsIn(stated), ...(version === undefined ? [] : heldIn(version))]);
  if (!holdsFiles(version?.asset_ids ?? [], payload)) return false;
  const values = payload.fields.map(({ value }) => value).filter((value) => value !== '');
  // A form has the text in parts, and a post has it whole.
  const isForm = version !== undefined && textsIn(version.fields).length > 0;
  const isWhole = isForm || !version?.body || values.includes(version.body);
  return values.length > 0 && isWhole && values.every((value) => held.has(value));
}

async function approvalOf(
  ctx: ReadContext,
  session: SessionRow,
  write: Pick<PreparedWrite, 'place' | 'payload' | 'signed_in'>,
): Promise<Carried | null> {
  if (session.approval_id === null) return null;
  const row = await ctx.trx
    .selectFrom('approvals')
    .select([
      'id',
      'state',
      'operation',
      'payload',
      'payload_hash',
      'draft_version_id',
      'venue_id',
      'account_id',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', session.approval_id)
    .executeTakeFirst();
  if (row === undefined) return null;
  const { id, state } = row;
  const approved = row.payload as ReleasePayload;
  if (row.operation === 'browser.act' || writePayloadSchema.safeParse(approved).success) {
    const is_same = row.payload_hash === payloadHash(write.payload);
    return { id, state, is_same, is_strict: true, once: id, approved };
  }
  // A console is the account's own, whichever of its hosts the page is on: it is one write, and nothing beside it.
  if (isExperiment(row.operation)) {
    return { id, state, is_same: putsExperiment(row, write), is_strict: true, once: id, approved };
  }
  const isText = await putsApprovedText(ctx, row, write);
  return {
    id,
    state,
    // Once it was used, the next page of an open form is a submission of its own.
    is_same: isText && (write.signed_in || state === 'approved'),
    is_strict: write.signed_in,
    // The version is the item's, whether the call named it or not, so that the write made again is the same one.
    once: write.signed_in
      ? id
      : payloadHash({ approval_id: id, ...write.payload, draft_version_id: row.draft_version_id }),
    approved,
  };
}

/** The scope is read from the profile. One whose sites are not known yet is taken for the stricter case. */
async function isSignedIn(ctx: ReadContext, session: SessionRow, address: string): Promise<boolean> {
  if (session.account_id === null) return false;
  const profile =
    session.profile_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('browser_profiles')
          .select('signed_in_origins')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', session.profile_id)
          .executeTakeFirst();
  const signed_in_origins = profile?.signed_in_origins ?? [];
  // The sign-in holds under `www.` and under each host of a `*.` as well, as the allow-list does.
  const hosts = signed_in_origins.flatMap((origin) => URL.parse(origin)?.hostname ?? []);
  return (
    signed_in_origins.length === 0 ||
    isInSignedInScope(address, { carries_profile: true, signed_in_origins }) ||
    isListed(URL.parse(address)?.hostname.toLowerCase() ?? '', hosts)
  );
}

/** Read once in a call: a handler prepares the same write for its state, its question and its act. */
const hashes = new WeakMap<ReadContext['trx'], Map<string, string>>();

async function hashOf(ctx: ReadContext, key: string): Promise<string> {
  const known = hashes.get(ctx.trx) ?? new Map<string, string>();
  hashes.set(ctx.trx, known);
  const before = known.get(key);
  if (before !== undefined) return before;
  const file = await ctx.files.get(key);
  if (file === null) throw refuse.state('gone', 'The file of an asset is not there any more.', 'asset.get');
  const hash = createHash('sha256');
  for await (const piece of file.body) hash.update(piece);
  const found = hash.digest('hex');
  known.set(key, found);
  return found;
}

/**
 * The assets that go into the file fields of the page: of the product of the session, with a file, and past their
 * demo-data check (chapter 11 section 3). A form for an app or a listing needs its pictures (chapter 19 section 10).
 */
async function filesToWrite(
  ctx: ReadContext,
  session: SessionRow,
  asked: NonNullable<AskedWrite['files']>,
): Promise<NonNullable<WritePayload['files']>> {
  const rows = await ctx.trx
    .selectFrom('assets as asset')
    .leftJoin('files as file', (join) =>
      join.onRef('file.id', '=', 'asset.file_id').onRef('file.org_id', '=', 'asset.org_id'),
    )
    .select([
      'asset.id',
      'asset.product_id',
      'asset.state',
      'asset.demo_check_result',
      'file.state as file_state',
      'file.name',
      'file.r2_key',
      'file.content_type',
      'file.size_bytes',
    ])
    .where('asset.org_id', '=', ctx.orgId)
    .where(
      'asset.id',
      'in',
      asked.map(({ asset_id }) => asset_id),
    )
    .execute();
  const files: z.output<typeof writtenFileSchema>[] = [];
  for (const { field, asset_id } of asked) {
    const row = rows.find(({ id }) => id === asset_id);
    if (row === undefined) throw refuse.notFound('asset');
    ctx.inScope(row.product_id);
    if (session.product_id !== null && row.product_id !== session.product_id) {
      throw refuse.invalid('files', 'An asset of another product does not go into this page.');
    }
    if (!canBeUsed(row)) {
      throw refuse.guardrail('demo_data', 'An asset has not passed its demo-data check.', {
        operation: 'asset.get',
      });
    }
    const { file_state, name, r2_key, content_type, size_bytes } = row;
    if (file_state !== 'ready' || name === null || r2_key === null || content_type === null) {
      throw refuse.state('without a file', 'This asset has no file that a page could take.', 'asset.get');
    }
    files.push({
      field,
      asset_id,
      name,
      content_type,
      size_bytes: Number(size_bytes),
      sha256: await hashOf(ctx, r2_key),
    });
  }
  return files;
}

/** The files as the broker fetches them: each from an address that lasts minutes and is in no row and no log. */
async function linksOf(ctx: WriteContext, { files = [] }: WritePayload) {
  if (files.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('assets as asset')
    .innerJoin('files as file', (join) =>
      join.onRef('file.id', '=', 'asset.file_id').onRef('file.org_id', '=', 'asset.org_id'),
    )
    .select(['asset.id', 'file.r2_key'])
    .where('asset.org_id', '=', ctx.orgId)
    .where('file.state', '=', 'ready')
    .where(
      'asset.id',
      'in',
      files.map(({ asset_id }) => asset_id),
    )
    .execute();
  const links = [];
  for (const { asset_id, ...file } of files) {
    const row = rows.find(({ id }) => id === asset_id);
    if (row === undefined)
      throw refuse.state('gone', 'The file of an asset is not there any more.', 'asset.get');
    // The broker holds what it fetched to the hash that was approved.
    const link = await ctx.files.downloadLink(row.r2_key, { name: file.name, lasts_seconds: linkSeconds });
    links.push({ ...file, link });
  }
  return links;
}

/** Reads what the write is about and refuses what no yes could allow. */
export async function prepareWrite(ctx: ReadContext, input: AskedWrite): Promise<PreparedWrite> {
  const session = await findSession(ctx, input.session_id);
  if (session.kind === 'sign_in' || session.kind === 'keep_alive') {
    throw refuse.state(
      session.kind === 'sign_in' ? 'a sign-in session' : 'a visit that keeps a sign-in alive',
      'Nothing is written in it.',
      'browser.session_open',
    );
  }
  const asked = input.files ?? [];
  if (input.fields.length === 0 && asked.length === 0 && input.control === null) {
    throw refuse.invalid('fields', 'Name a field to fill in or a control to press.');
  }
  const opens = mayOpen(input.address, {
    hosts: session.allow_list,
    platform_hosts: doorOf(ctx).platform_hosts,
  });
  if (!opens.ok) throw refuse.guardrail('allow_list', `${opens.reason}.`);
  const code = input.fields.find(({ name }) =>
    isCodeField({ name, label: null, type: null, autocomplete: null }),
  );
  if (code !== undefined) {
    throw refuse.guardrail(
      'code_field',
      `"${code.name}" asks for a sign-in code. No agent types one: open a hand-off.`,
      { operation: 'browser.handoff_open' },
    );
  }
  const place = await placeOfPage(ctx, session, input.address);
  if (place === undefined || !place.rule.may_write) {
    throw refuse.guardrail(
      'browser_rule',
      'The rulebook allows no write by the browser on this site. A person does it by hand.',
      { operation: 'venue.get' },
    );
  }
  const payload: WritePayload = {
    address: input.address,
    account_id: session.account_id,
    fields: input.fields.map(({ name, value }) => ({ name, value })),
    control: input.control,
    draft_version_id: input.draft_version_id ?? null,
    ...(asked.length === 0 ? {} : { files: await filesToWrite(ctx, session, asked) }),
  };
  const signed_in = await isSignedIn(ctx, session, input.address);
  const carries = await approvalOf(ctx, session, { place, payload, signed_in });
  return { session, place, payload, signed_in, carries };
}

/** Whether the session does what a person or a standing approval already released (21 section 14). */
export const isReleased = ({ carries }: PreparedWrite): boolean =>
  carries !== null &&
  ((carries.state === 'approved' && (carries.is_same || carries.is_strict)) ||
    (carries.state === 'used' && carries.is_same));

/** The key of a write that no approval of the session names: the same write twice in one session is one. */
export const onceOf = ({ session, payload, carries }: PreparedWrite): string =>
  carries !== null && !carries.is_strict ? carries.once : payloadHash({ session_id: session.id, ...payload });

export function mustRun(session: SessionRow): void {
  if (session.state === 'running') return;
  const isHeld = session.state === 'handoff';
  throw refuse.state(
    isHeld ? 'held for a person' : session.state,
    isHeld
      ? 'Nothing is read or written until the person hands it back.'
      : 'Only a session that runs has a page.',
    isHeld ? 'browser.session_get' : 'browser.session_open',
  );
}

/* ------------------------------------------------------------------------------ outside a signed-in scope */

/**
 * On the site of the demo data the plan of the scene is what was agreed: what is typed stands in one of its steps, and
 * no file is given away.
 */
function standsInScene({ name, steps }: Scene, { fields, files }: WritePayload): void {
  if (files !== undefined) {
    throw refuse.guardrail('approved_text', 'A scene of the capture plan uploads no file.', {
      operation: 'asset.capture_plan_get',
    });
  }
  const foreign = fields.find(({ value }) => value !== '' && !steps.some(({ text }) => text.includes(value)));
  if (foreign === undefined) return;
  throw refuse.guardrail(
    'approved_text',
    `No step of the scene "${name}" states what is typed into "${foreign.name}".`,
    { operation: 'asset.capture_plan_get' },
  );
}

/**
 * D26: outside a signed-in scope the text is a draft that passed the eight checks and that a person approved
 * once. Every field holds a text of that version, to the character.
 */
export async function textWasApproved(
  ctx: ReadContext,
  { session, place, payload }: PreparedWrite,
): Promise<void> {
  if (place.scene !== undefined) return standsInScene(place.scene, payload);
  if (payload.fields.length === 0 && payload.files === undefined) return;
  const { trx, orgId } = ctx;
  if (payload.draft_version_id === null) {
    throw refuse.invalid('draft_version_id', 'Name the approved version whose text is written.');
  }
  const version = await readTexts(ctx, payload.draft_version_id);
  if (version === undefined) throw refuse.notFound('version of a draft');
  ctx.inScope(version.product_id);
  if (version.state === 'stale' || version.state === 'discarded') {
    throw refuse.state(version.state, 'Its text is not sent any more.', 'draft.get');
  }
  const stopped = stopping(await readChecks(trx, orgId, version.id));
  if (stopped !== undefined) {
    throw refuse.guardrail(stopped.check, whyStopped(stopped), { operation: 'draft.check' });
  }
  const approved = await trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', orgId)
    .where('draft_version_id', '=', version.id)
    // By a person, or under the standing approval whose item this session carries.
    .where((eb) => eb.or([eb('decided_by', 'is not', null), eb('id', '=', session.approval_id)]))
    .where('state', 'in', ['approved', 'used'])
    .executeTakeFirst();
  if (approved === undefined) {
    throw refuse.state(
      'not approved',
      'A person approves the text once, and then it may be written on each listed site.',
      'approval.request',
    );
  }
  if (!holdsFiles(version.asset_ids, payload)) {
    throw refuse.guardrail('approved_text', 'A file is not one of the approved version.', {
      operation: 'draft.get',
    });
  }
  const held = heldIn(version);
  const foreign = payload.fields.find(({ value }) => value !== '' && !held.has(value));
  if (foreign !== undefined) {
    throw refuse.guardrail(
      'approved_text',
      `The value of "${foreign.name}" is not in the approved version.`,
      {
        operation: 'draft.get',
      },
    );
  }
}

/* -------------------------------------------------------------------------------------- what is asked for */

const byBrowser: readonly StandingKind[] = ['listing_change', 'directory_form', 'browser_post'];

/** The kind of standing approval that could cover it, by what the task is for (28 section 2.2). */
const standingKindOf = (taskKind: string): StandingKind | null =>
  standingKinds.find(
    ({ key, task_kinds }) => byBrowser.includes(key) && (task_kinds as readonly string[]).includes(taskKind),
  )?.key ?? null;

export async function itemOf(
  ctx: ReadContext,
  { session, place, payload }: PreparedWrite,
  note: string | null,
): Promise<ReleaseItem<WritePayload>> {
  const task =
    session.task_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('tasks')
          .select(['kind', 'campaign_id', 'record_kind', 'record_id'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', session.task_id)
          .executeTakeFirst();
  const draft =
    payload.draft_version_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('draft_versions as version')
          .innerJoin('drafts as draft', (join) =>
            join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
          )
          .select(['draft.text_kind', 'draft.product_id'])
          .where('version.org_id', '=', ctx.orgId)
          .where('version.id', '=', payload.draft_version_id)
          .executeTakeFirst();
  if (payload.draft_version_id !== null) {
    if (draft === undefined) throw refuse.notFound('version of a draft');
    ctx.inScope(draft.product_id);
  }
  const isListing = task?.record_kind === 'store_listing' || task?.record_kind === 'venue_listing';
  return {
    payload,
    product_id: session.product_id,
    campaign_id: task?.campaign_id ?? null,
    task_id: session.task_id,
    draft_version_id: payload.draft_version_id,
    record:
      isListing && task.record_kind !== null && task.record_id !== null
        ? { kind: task.record_kind, id: task.record_id }
        : null,
    standing_kind: task === undefined ? null : standingKindOf(task.kind),
    text_kind: draft?.text_kind ?? null,
    venue_id: place.id,
    account_id: session.account_id,
    route: 'browser',
    note,
  };
}

/* ------------------------------------------------------------------------------------------- doing it */

export type Done =
  | { readonly state: 'done'; readonly url: string | null; readonly step: number }
  | { readonly state: 'handoff'; readonly handoff_id: string };

export interface ToWrite {
  readonly session: SessionRow;
  readonly payload: WritePayload;
  readonly once: string;
  /** The item that it carries out. Left out: that of the session, if any. */
  readonly approval_id?: string;
}

/** Has the broker do it, once for one key. What the page does not allow becomes a hand-off. */
export async function writeOnPage(ctx: WriteContext, write: ToWrite): Promise<Done> {
  return (await askToWrite(ctx, write)).done;
}

async function askToWrite(
  ctx: WriteContext,
  { session, payload, once, approval_id }: ToWrite,
): Promise<{ readonly done: Done; readonly was_pressed: boolean }> {
  const said = await askBroker(ctx, session.id, 'act', {
    once,
    address: payload.address,
    fields: payload.fields,
    control: payload.control,
    files: await linksOf(ctx, payload),
    rules: { hosts: session.allow_list, platform_hosts: [...doorOf(ctx).platform_hosts], may_write: true },
  });
  if (said.outcome === 'done') {
    return { done: { state: 'done', url: said.url, step: said.step }, was_pressed: true };
  }
  const { reason, detail, origin, was_pressed } = said;
  if (was_pressed) {
    // The person who comes says whether it was sent, and then the records are made from this.
    await noteUnknown(ctx, session, once, {
      approval_id: approval_id ?? session.approval_id,
      draft_version_id: payload.draft_version_id,
      submits: submitsText(payload),
    });
  }
  const { handoff } = await holdForPerson(ctx, session, { reason, detail, origin });
  return { done: { state: 'handoff', handoff_id: handoff.id }, was_pressed };
}

/** It put something on the page, pressed a control, and names the version that it is of: that is a post. */
const submitsText = ({ fields, files = [], control, draft_version_id }: WritePayload): boolean =>
  fields.length + files.length > 0 && control !== null && draft_version_id !== null;

export interface Posted {
  readonly product_id: string | null;
  readonly campaign_id: string | null;
  readonly task_id: string | null;
  readonly draft_version_id: string | null;
  /** Null for a form outside a signed-in scope, whose text was approved once for many places. */
  readonly approval_id: string | null;
  readonly venue_id: string;
  readonly account_id: string | null;
  /** The page that was written on, and the address that the site gave the post, if any. */
  readonly address: string;
  readonly url: string | null;
}

/** The address of the post, for the live check and for its replies (21 section 9). */
export async function recordPlacement(ctx: WriteContext, posted: Posted): Promise<string> {
  const { address, url, ...about } = posted;
  const made = await ctx.trx
    .insertInto('placements')
    .values({
      ...about,
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      route: 'browser',
      url: url ?? address,
      // The site gave the post no address of its own: the page is shared with others.
      is_shared_url: url === null,
      posted_by_kind: 'platform',
      posted_at: ctx.now,
      next_check_at: nextPlacementCheck(ctx.now, ctx.now),
    })
    // A write that changed something at an address we know, such as a listing, makes no second placement.
    .onConflict((oc) => oc.columns(['org_id', 'url']).where('is_shared_url', '=', false).doNothing())
    .returning(['id', 'product_id', 'task_id', 'posted_at'])
    .executeTakeFirst();
  if (made !== undefined) {
    await addPlacementMechanismChecks(ctx.port, made);
    await ctx.emit({
      name: 'placement.recorded',
      record: { kind: 'placement', id: made.id },
      product_id: posted.product_id,
      state_after: 'recorded',
    });
    return made.id;
  }
  const known = await ctx.trx
    .selectFrom('placements')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('url', '=', url)
    .where('is_shared_url', '=', false)
    .executeTakeFirstOrThrow();
  return known.id;
}

/** The states between where a task stands when its post is made and `done`. */
const wayToDone: Readonly<Record<string, readonly string[]>> = {
  // Its hand-off lapsed, and it was put back for another try.
  scheduled: ['preparing', 'sending', 'done'],
  preparing: ['sending', 'done'],
  sending: ['done'],
};

/** The post stands, so its task is done. One that waits for another yes goes on waiting. */
export async function endTask(ctx: WriteContext, taskId: string | null): Promise<void> {
  if (taskId === null) return;
  const task = await ctx.trx
    .selectFrom('tasks')
    .select(['state', 'queue_group'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (task === undefined) return;
  const isHeld = task.state === 'needs_person' && task.queue_group === 'unblock';
  const way = isHeld ? ['done'] : (wayToDone[task.state] ?? []);
  let from = task.state;
  for (const to of way) {
    // The steps between are over in this same moment. The last one tells the event.
    await follow(deskOf(ctx), 'tasks', taskId, {
      from: [from],
      to,
      ...(to === 'done' ? { event: 'task.done' as const } : {}),
    });
    from = to;
  }
}

/**
 * What a write outside a signed-in scope leaves (19 section 10, row 9). A text that was filled in and submitted
 * is a placement, and ends its task. A form can have several pages, and only the site knows which is the last: a
 * later page of it makes no second placement, and gives the one that is there the address that it reached. A
 * control that is pressed with nothing filled in submits no text.
 */
export async function recordSubmission(
  ctx: WriteContext,
  { session, place, payload, carries }: PreparedWrite,
  url: string | null,
): Promise<string | null> {
  // What a scene shows of the demo data is no post.
  if (place.id === null) return null;
  return recordSubmitted(ctx, {
    session,
    venue_id: place.id,
    approval_id: carries?.id ?? null,
    draft_version_id: payload.draft_version_id,
    submits: submitsText(payload),
    address: payload.address,
    url,
  });
}

export interface Submitted {
  readonly session: SessionRow;
  readonly venue_id: string;
  readonly approval_id: string | null;
  readonly draft_version_id: string | null;
  readonly submits: boolean;
  /** The page that was written on, and the address that the site gave the post, if any. */
  readonly address: string;
  readonly url: string | null;
}

/** The same for a write that a person found on the site (`settling.ts`). */
export async function recordSubmitted(
  ctx: WriteContext,
  { session, venue_id, approval_id, draft_version_id, submits, address, url }: Submitted,
): Promise<string | null> {
  if (!submits && session.task_id === null) return null;
  const before = await ctx.trx
    .selectFrom('placements')
    .select(['id', 'url', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('route', '=', 'browser')
    .where('venue_id', '=', venue_id)
    .where('task_id', 'is not distinct from', session.task_id)
    .$if(submits, (query) => query.where('draft_version_id', '=', draft_version_id))
    .orderBy('posted_at', 'desc')
    .orderBy('id')
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (before !== undefined) {
    if (url !== null && url !== before.url && before.state === 'recorded') {
      const other = await ctx.trx
        .selectFrom('placements')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('url', '=', url)
        .where('is_shared_url', '=', false)
        .executeTakeFirst();
      if (other !== undefined) return other.id;
      await ctx.trx
        .updateTable('placements')
        .set({ url, is_shared_url: false })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', before.id)
        .execute();
    }
    return before.id;
  }
  if (!submits) return null;
  const task =
    session.task_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('tasks')
          .select(['product_id', 'campaign_id'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', session.task_id)
          .executeTakeFirst();
  const placement_id = await recordPlacement(ctx, {
    product_id: task?.product_id ?? session.product_id,
    campaign_id: task?.campaign_id ?? null,
    task_id: session.task_id,
    draft_version_id,
    approval_id,
    venue_id,
    account_id: session.account_id,
    address,
    url,
  });
  await endTask(ctx, session.task_id);
  return placement_id;
}

export type Sent =
  | (Extract<Done, { state: 'done' }> & { readonly placement_id: string | null })
  | Extract<Done, { state: 'handoff' }>
  | { readonly state: 'stays'; readonly leave: Exclude<Leave, { outcome: 'go' }> };

/**
 * Sends an approved item in a session that runs. It asks the release rule at the moment of leaving. The key
 * of the write is the approval itself: when this transaction is lost after the broker acted, the next try is
 * told what the first one did, and nothing is posted twice.
 */
export async function sendApproved(
  ctx: WriteContext,
  session: SessionRow,
  item: { readonly approval_id: string; readonly payload: WritePayload } & Partial<
    Pick<Carried, 'once' | 'approved'>
  >,
): Promise<Sent> {
  const { approval_id, payload } = item;
  const desk = deskOf(ctx);
  // The item of `approval.request` is a text. That the write puts exactly it on the page was proved just before
  // (`putsApprovedText`), and here the stored item is held to the hash that was approved.
  const leave = await mayLeave(desk, { approval_id, payload: item.approved ?? payload });
  if (leave.outcome !== 'go') return { state: 'stays', leave };
  if (!(await beginSending(desk, approval_id))) {
    throw refuse.state('being sent', 'Another call sends it now.', 'approval.get');
  }
  const once = item.once ?? approval_id;
  const { done, was_pressed } = await askToWrite(ctx, { session, payload, once, approval_id });
  if (done.state === 'handoff') {
    // It is not sent a second time by this: after a press, only the word of a person makes its key free again.
    await markRefused(
      desk,
      approval_id,
      was_pressed
        ? 'It was pressed, and nobody knows yet whether it was sent. A person looks on the site'
        : 'The page asked for something that a person has to do',
    );
    return done;
  }
  await markSent(desk, approval_id);
  const { row } = leave;
  const placement_id =
    row.venue_id === null || isExperiment(row.operation)
      ? null
      : await recordPlacement(ctx, {
          product_id: row.product_id,
          campaign_id: row.campaign_id,
          task_id: row.task_id,
          draft_version_id: row.draft_version_id,
          approval_id: row.id,
          venue_id: row.venue_id,
          account_id: row.account_id,
          address: payload.address,
          url: done.url,
        });
  await endTask(ctx, row.task_id);
  return { ...done, placement_id };
}
