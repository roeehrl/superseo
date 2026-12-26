/**
 * The prompt of a run as it would have been with a candidate version of a platform layer: for a shadow run of
 * an instruction version or of a playbook version. Chapter 16 section 11.3, chapter 22 section 16.8.
 *
 * It starts from the prompt that the run stored, and not from the versions that are current now, so that the
 * live request and the candidate's differ in the one layer and in nothing else.
 */
import { agentType } from '@superseo/api-contract/manifest/agents';
import type { ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import type { Database, Trx } from '@superseo/db';
import type { CandidateInstructions, CandidateRequest, KeptRequest, Message } from '@superseo/llm';
import { z } from 'zod';
import { baseOfRun } from '../runs.ts';
import { type RunRow, readRun } from '../trace.ts';
import { closingOf, type PromptBlock, systemOf } from './assemble.ts';
import { closingTextOf, textOf, titleOf, type VersionRow } from './layers.ts';

interface Placed extends PromptBlock {
  /** The version it was read from. Null for a block that is no stored layer. */
  readonly versionId: string | null;
}

/** What takes the place of the live version. */
interface Change {
  readonly layer: 1 | 2 | 3;
  readonly subject: ObservabilitySubject;
  /** What narrows it stands after what holds for every agent, as `loadLayers` has it. */
  readonly forEveryAgent: boolean;
  /** Every version of the same instructions. */
  readonly versions: ReadonlySet<string>;
  /** Null: the candidate has no such layer. */
  readonly version: VersionRow | null;
}

const blocksSchema = z.array(
  z.object({ layer: z.number(), subject: z.string().nullable(), title: z.string(), text: z.string() }),
);

/** The blocks that the run was given. Null where they are gone with its trace. */
async function storedPrompt(trx: Trx, orgId: string, runId: string): Promise<Placed[] | null> {
  const rows = await trx
    .selectFrom('run_content')
    .select(['kind', 'content'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('step_id', 'is', null)
    .where('is_shadow', '=', false)
    .where('kind', 'in', ['instructions', 'reference'])
    .orderBy('seq')
    .orderBy('created_at')
    .execute();
  const contents = rows.map(({ kind, content }) => ({ kind, held: content as Record<string, unknown> }));
  const whole = contents.find(({ held }) => held.once === 'prompt');
  if (whole === undefined) return null;
  // Each layer is stored as a piece with its version, in the order that the blocks have too.
  const versions = contents.flatMap(({ kind, held }) =>
    kind === 'instructions' ? [z.string().nullable().parse(held.version_id)] : [],
  );
  return blocksSchema
    .parse(whole.held.value)
    .map((block, at) => ({ ...block, versionId: versions[at] ?? null }) as Placed);
}

const versionsOf = async (trx: Trx, instructionId: string) =>
  new Set(
    (
      await trx
        .selectFrom('instruction_versions')
        .select('id')
        .where('instruction_id', '=', instructionId)
        .execute()
    ).map(({ id }) => id),
  );

/** Null where the candidate is for another agent type, another product type, or a layer this agent does not get. */
async function changeFor(
  trx: Trx,
  run: RunRow,
  candidate: { readonly instructionVersionId: string | null; readonly playbookVersionId: string | null },
): Promise<Change | null> {
  const base = await baseOfRun(trx, run);
  if (base === undefined) return null;
  const gets = (layer: number) => (agentType(base).instruction_layers as readonly number[]).includes(layer);
  const productType =
    run.productId === null
      ? null
      : ((
          await trx
            .selectFrom('products')
            .select('type')
            .where('org_id', '=', run.orgId)
            .where('id', '=', run.productId)
            .executeTakeFirst()
        )?.type ?? null);

  let versionId = candidate.instructionVersionId;
  if (candidate.playbookVersionId !== null) {
    const playbook = await trx
      .selectFrom('playbook_versions')
      .select(['product_type', 'instruction_version_id'])
      .where('id', '=', candidate.playbookVersionId)
      .executeTakeFirstOrThrow();
    if (playbook.product_type !== productType || !gets(3)) return null;
    versionId = playbook.instruction_version_id;
    if (versionId === null) {
      const live = await trx
        .selectFrom('instructions')
        .select('id')
        .where('org_id', 'is', null)
        .where('layer', '=', 'playbook')
        .where('product_type', '=', productType)
        .executeTakeFirst();
      if (live === undefined) return null;
      const versions = await versionsOf(trx, live.id);
      return { layer: 3, subject: 'playbooks', forEveryAgent: true, versions, version: null };
    }
  }
  if (versionId === null) throw new Error('A shadow run without a candidate');
  const version = await trx
    .selectFrom('instruction_versions as v')
    .innerJoin('instructions as i', 'i.id', 'v.instruction_id')
    .select([
      'i.id as instruction_id',
      'i.layer',
      'i.locked',
      'i.agent_type',
      'i.product_type',
      'v.items',
      'v.conflicts',
      'v.summary',
    ])
    .where('v.id', '=', versionId)
    .where('i.org_id', 'is', null)
    .executeTakeFirst();
  if (version === undefined) throw new Error(`${versionId} is no version of a platform layer`);
  const change = {
    forEveryAgent: version.agent_type === null,
    versions: await versionsOf(trx, version.instruction_id),
    version,
  };
  if (version.layer === 'playbook') {
    if (version.product_type !== productType || !gets(3)) return null;
    return { ...change, layer: 3, subject: 'playbooks' };
  }
  if (version.agent_type !== null && version.agent_type !== base) return null;
  if (version.locked) return { ...change, layer: 1, subject: 'safety_layers' };
  return gets(2) ? { ...change, layer: 2, subject: 'base_instructions' } : null;
}

/** The blocks with one layer's text changed, where the live version stood or where its layer has its place. */
function placed(
  blocks: readonly Placed[],
  layer: number,
  { subject, versions, forEveryAgent }: Change,
  text: string,
): Placed[] {
  const block: Placed[] =
    text.trim() === '' ? [] : [{ layer, subject, title: titleOf(layer), text, versionId: null }];
  const isLive = (one: Placed) =>
    one.layer === layer && one.versionId !== null && versions.has(one.versionId);
  if (blocks.some(isLive)) return blocks.flatMap((one) => (isLive(one) ? block : [one]));
  const at = forEveryAgent
    ? blocks.findIndex((one) => one.layer >= layer)
    : blocks.findIndex((one) => one.layer > layer);
  return at < 0 ? [...blocks, ...block] : [...blocks.slice(0, at), ...block, ...blocks.slice(at)];
}

/**
 * The closing rules stand in the first message after the text from outside, and at the end of each answer of a
 * tool that brought more of it in. A page that repeats them somewhere else is left as it is.
 */
function withClosing(messages: readonly Message[], from: string, to: string): Message[] {
  if (from === '' || from === to) return [...messages];
  const [opening] = messages;
  return messages.map((message): Message => {
    if (message.role === 'tool') {
      const parts = message.parts.map((part) =>
        part.output.endsWith(from) ? { ...part, output: `${part.output.slice(0, -from.length)}${to}` } : part,
      );
      return { ...message, parts };
    }
    if (message !== opening || message.role !== 'user') return message;
    const [first, ...rest] = message.parts;
    if (first?.type !== 'text') return message;
    const at = first.text.lastIndexOf(from);
    if (at < 0) return message;
    const text = `${first.text.slice(0, at)}${to}${first.text.slice(at + from.length)}`;
    return { ...message, parts: [{ ...first, text }, ...rest] };
  });
}

/** The request with the change in it. Null when it is the same request. */
export function requestWith(
  request: Pick<KeptRequest, 'system' | 'messages'>,
  live: readonly Placed[],
  change: Change,
): CandidateRequest | null {
  const { version, layer } = change;
  let blocks = placed(live, layer, change, version === null ? '' : textOf(version));
  if (layer === 1) {
    blocks = placed(blocks, 11, change, version === null ? '' : closingTextOf(version));
    if (!blocks.some((block) => block.layer === 1)) {
      throw new Error('The candidate leaves no safety layer, and no agent runs without one');
    }
  }
  const system = systemOf(blocks);
  const [before, after] = [closingOf(live), closingOf(blocks)];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const texts = (all: readonly { text: string }[]) => all.map(({ text }) => text);
  if (!same(texts(systemOf(live)), texts(request.system))) {
    throw new Error('The sampled call was not made with the prompt of its run');
  }
  if (same(texts(system), texts(request.system)) && before === after) return null;
  const kept = new Set(texts(system));
  return {
    system,
    messages: withClosing(request.messages, before, after),
    shared: {
      system: request.system.filter(({ text }) => kept.has(text)),
      messages: before === after ? request.messages : withClosing(request.messages, before, ''),
    },
  };
}

/** For the shadow runs of the worker. The database is that of the main server: it reads one organization. */
export function createCandidateInstructions({
  database,
}: {
  readonly database: Database;
}): CandidateInstructions {
  return async ({ orgId, runId, request, candidate }) => {
    const found = await database.transaction(
      { kind: 'job', app: 'app', orgId },
      async (trx) => {
        const run = await readRun(trx, orgId, runId);
        if (run === null) return null;
        const live = await storedPrompt(trx, orgId, runId);
        const change = live === null ? null : await changeFor(trx, run, candidate);
        return live === null || change === null ? null : { live, change };
      },
      { readOnly: true },
    );
    return found === null ? null : requestWith(request, found.live, found.change);
  };
}
