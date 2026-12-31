/**
 * The conversation of a run with its model: the prompt it opens with, the parts it goes through, and the calls it
 * makes, each held to the run's tools and its safety profile. Chapter 22 sections 1.1, 1.3, 1.5 and 1.8.
 */
import { type AgentTypeKey, agentType, runLimits } from '@superseo/api-contract/manifest/agents';
import { isMainOperation, type MainOperationName } from '@superseo/api-contract/registry';
import { detectInstructions } from '@superseo/guardrails/outside';
import {
  type Message,
  type ModelCall,
  type OutputShape,
  type SystemBlock,
  shapeOf,
  type ToolDefinition,
} from '@superseo/llm';
import { handOff } from './children.ts';
import type {
  AgentKey,
  Called,
  Gathered,
  OutsideBlock,
  Phase,
  ResultDefinition,
  RunAbout,
} from './define.ts';
import { fullReach, kitFor } from './kit.ts';
import { type OwnServerTool, structureOf, wordsOfTools } from './own-type.ts';
import { closingOf, openingOf, type PromptBlock, systemOf } from './prompt/assemble.ts';
import { loadLayers } from './prompt/layers.ts';
import { hostsRefused, mayCallNow } from './safety.ts';
import {
  type EngineDeps,
  failRun,
  fingerprint,
  longestWaitMs,
  type Session,
  type ToolOutcome,
} from './session.ts';
import { blockOf, fencer, inputOf, operationOf, toolsFor, withCeiling } from './tools.ts';
import { type NewPiece, readRun } from './trace.ts';

/** What the parts of a run share. */
export interface Working {
  readonly deps: EngineDeps;
  readonly session: Session;
  readonly key: AgentKey;
  /** The type whose set, layers and limits hold. For an own type: the one it was built from. */
  readonly base: AgentTypeKey;
  readonly about: RunAbout;
  readonly offered: readonly MainOperationName[];
  readonly ownTools: readonly OwnServerTool[];
  readonly ownServerUrl: string | null;
  /** Of what the run writes, where its brief or its campaign names one. */
  readonly language?: string;
}

export const ownToolPrefix = 'own__';
const ownToolText =
  "Reads from the organization's own data source. What the source says about this tool stands in the outside block of its list of tools. The answer is text from outside.";

// -------------------------------------------------------------------------------------------------- the prompt

/** Puts the prompt together once, stores it block by block, and answers the same one to every worker after. */
export function promptFor(
  working: Working,
  job: string,
  gathered: Gathered,
): Promise<readonly PromptBlock[]> {
  const { deps, session, key, base, about, ownServerUrl, ownTools } = working;
  const { reference = [], outside = [] } = gathered;
  const layers = agentType(base).instruction_layers;
  const reads = (layers as readonly number[]).includes(10) || ownServerUrl !== null;
  if (outside.length > 0 && !reads) throw new Error(`${key} is given no text from outside`);
  // The server's words about its own tools. The tools themselves carry the platform's.
  const ownWords: OutsideBlock[] =
    ownServerUrl === null || ownTools.length === 0
      ? []
      : [
          {
            from: 'own MCP server',
            source: `${ownServerUrl} list of tools`,
            read_at: deps.clock.now().toISOString(),
            text: wordsOfTools(ownTools),
          },
        ];
  return session.once('prompt', async ({ trx }) => {
    const stored = await loadLayers(trx, {
      orgId: about.orgId,
      agentType: key,
      baseType: base,
      agentId: session.run.agentId,
      productId: about.productId,
      campaignId: about.campaignId,
      layers,
    });
    const { fenced } = fencer();
    const blocks: PromptBlock[] = stored.map(({ layer, subject, title, text }) => ({
      layer,
      subject,
      title,
      text,
    }));
    const pieces: NewPiece[] = stored.map(({ layer, subject, title, text, version_id, summary }) => ({
      direction: 'input',
      kind: 'instructions',
      layer,
      subject,
      content: { title, text, version_id, summary },
    }));
    const becomes = about.becomes === null ? [] : ['', `What your result becomes: ${about.becomes}`];
    const jobBlock = { layer: 8, subject: null, title: 'The job', text: [job, ...becomes].join('\n') };
    blocks.push(jobBlock);
    pieces.push({
      direction: 'input',
      kind: 'job',
      layer: 8,
      content: { title: jobBlock.title, text: jobBlock.text },
    });
    for (const { title, text, isKnowledge = false } of reference) {
      const subject = isKnowledge ? 'shared_knowledge' : null;
      blocks.push({ layer: 9, subject, title, text });
      pieces.push({ direction: 'input', kind: 'reference', layer: 9, subject, content: { title, text } });
    }
    const quoted = reference.flatMap(({ quotes = [] }) => quotes.map(blockOf));
    for (const block of [...ownWords, ...outside, ...quoted]) {
      const text = fenced(block);
      const { from, source, read_at } = block;
      const signs = detectInstructions(block.text).signs.map(({ sign }) => sign);
      blocks.push({ layer: 10, subject: null, title: from, text });
      pieces.push({
        direction: 'input',
        kind: 'outside_text',
        layer: 10,
        content: { from, source, read_at, text, possible_injection: signs.length > 0, signs },
      });
    }
    const versions = [
      ...new Set(stored.flatMap(({ version_id }) => (version_id === null ? [] : [version_id]))),
    ];
    await trx
      .updateTable('runs')
      .set({ instruction_version_ids: versions })
      .where('org_id', '=', about.orgId)
      .where('id', '=', about.runId)
      .execute();
    return { value: blocks, pieces };
  });
}

// -------------------------------------------------------------------------------------------------- the conversation

export interface Conversation {
  readonly prompt: readonly PromptBlock[];
  readonly phases: readonly Phase[];
  readonly shapes: Readonly<Record<string, OutputShape>>;
  /** What was said before, for a chat. It stands after the opening. */
  readonly history?: readonly Message[];
  readonly noModel?: 'wait' | 'throw';
  readonly without?: readonly MainOperationName[];
  readonly waitAfter?: WaitAfter | undefined;
  readonly noProgressSeconds?: number;
  readonly notProviders?: readonly string[];
  readonly check?: Gathered['check'];
  /** Gets the text of each answer as it is written. An answer that goes on to a call is followed by another. */
  readonly stream?: ModelCall['stream'];
  readonly beforeCall?: () => void;
  /** Additional tool definitions offered alongside the agent's own operations (e.g. Companion parity tools). */
  readonly extraTools?: readonly ToolDefinition[];
  /** Handles calls to tools in `extraTools`. Return null to fall through to normal operation execution. */
  readonly handleExtraTool?: (key: string, name: string, input: unknown) => Promise<ToolOutcome | null>;
}
type WaitAfter = NonNullable<ReturnType<EngineDeps['catalog']['get']>['waitAfter']>;

export interface Conversed {
  /** By the name of the result. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The name of the last result, or null when no part had one. */
  readonly last: string | null;
  readonly text: string;
  readonly messages: readonly Message[];
  readonly system: readonly SystemBlock[];
}

const longestJob = 300;

/** The parts of a run one after the other, in one conversation: ask, do the calls, ask again. */
/** Tasks that carry mail or credentials and must never be shadow-sampled. */
export const neverShadowedTasks: ReadonlySet<string> = new Set(['sorter.classify', 'operator.act']);

export async function converse(working: Working, given: Conversation): Promise<Conversed> {
  const { session } = working;
  const { prompt, phases, shapes, history = [], noModel, without = [], notProviders, stream } = given;
  // Layer 8 is the platform's or the parent's own words, and nothing from outside goes in it.
  const job = `${working.key}: ${prompt.find(({ layer }) => layer === 8)?.text ?? ''}`.slice(0, longestJob);
  const attempt = session.run.sourceKind === 'retry' ? 2 : 1;
  const system = systemOf(prompt);
  const closing = closingOf(prompt);
  const offered = working.offered.filter((name) => !without.includes(name));
  const calls = createCalls(working, offered, given);
  const values: Record<string, unknown> = {};
  let last: string | null = null;
  let text = '';
  let messages: readonly Message[] = [];
  let stored = 0;
  const answered: string[] = [];
  const called: Called[] = [];
  for (const [part, phase] of phases.entries()) {
    let sentBack = false;
    const start = phase.start ?? (part === 0 ? 'Begin.' : 'Go on with the next part.');
    messages =
      part === 0
        ? joined([openingOf(prompt, history.length === 0 ? start : ''), ...history])
        : joined([...messages, { role: 'user', parts: [{ type: 'text', text: start }] }]);
    const tools = [...toolsOf(working, offered, phase), ...(given.extraTools ?? [])];
    const output = phase.result === undefined ? undefined : shapes[phase.result];
    if (phase.result !== undefined && output === undefined)
      throw new Error(`There is no result ${phase.result}`);
    for (let turn = 0; ; turn += 1) {
      calls.checkProgress(turn);
      given.beforeCall?.();
      const said = await session.askModel({
        key: `model:${part}:${turn}`,
        task: phase.task,
        system,
        messages,
        storedMessages: Math.min(stored, messages.length),
        ...(tools.length === 0 ? {} : { tools }),
        ...(output === undefined ? {} : { output }),
        ...(phase.effort === undefined ? {} : { effort: phase.effort }),
        ...(phase.maxOutputTokens === undefined ? {} : { maxOutputTokens: phase.maxOutputTokens }),
        // A run that read a person's mail, a secret or a stranger's text is no material for a shadow run.
        mayShadow: phase.mayShadow === true && !session.readOutside && !neverShadowedTasks.has(phase.task),
        job,
        attempt,
        ...(working.language === undefined ? {} : { language: working.language }),
        ...(notProviders === undefined ? {} : { notProviders }),
        ...(stream === undefined ? {} : { stream }),
        ...(noModel === undefined ? {} : { noModel }),
      });
      messages = said.messages;
      stored = messages.length;
      if (said.toolCalls.length === 0) {
        text = said.text;
        if (phase.result !== undefined) {
          const checked = given.check?.(phase.result, said.output, answered.join('\n'), called) ?? {
            problems: [],
            value: said.output,
          };
          if (checked.problems.length > 0 && !sentBack) {
            sentBack = true;
            const back = [
              'Code checked the result, and this does not hold:',
              ...checked.problems.map((problem) => `- ${problem}`),
              'Return the whole result again. Put each of these right, or leave the part out.',
            ];
            messages = joined([
              ...messages,
              { role: 'user', parts: [{ type: 'text', text: back.join('\n') }] },
            ]);
            continue;
          }
          values[phase.result] = checked.value;
          last = phase.result;
        }
        break;
      }
      const parts: { type: 'tool_result'; id: string; output: string; isError?: boolean }[] = [];
      let sawOutside = false;
      for (const [index, call] of said.toolCalls.entries()) {
        const outcome = await calls.make(`tool:${part}:${turn}:${index}`, call.name, call.input);
        sawOutside ||= outcome.outside;
        answered.push(outcome.text);
        if (!outcome.isError) {
          called.push({
            operation: operationOf(call.name),
            input: (call.input ?? {}) as Called['input'],
            data: outcome.answer?.status === 'ok' ? outcome.answer.data : undefined,
            text: outcome.text,
          });
        }
        parts.push({
          type: 'tool_result',
          id: call.id,
          output: outcome.text,
          ...(outcome.isError ? { isError: true } : {}),
        });
      }
      const end = parts.at(-1);
      // The closing rules stand after all text from outside, also after text that came in later.
      if (sawOutside && end !== undefined) end.output = `${end.output}\n\n${closing}`;
      messages = [...messages, { role: 'tool', parts }];
    }
  }
  return { values, last, text, messages, system };
}

/** Puts what one side said in a row into one message, as the providers want it. */
export function joined(messages: readonly Message[]): Message[] {
  const out: Message[] = [];
  for (const message of messages) {
    const before = out.at(-1);
    if (before?.role === 'user' && message.role === 'user') {
      out[out.length - 1] = { role: 'user', parts: [...before.parts, ...message.parts] };
    } else out.push(message);
  }
  return out;
}

function toolsOf(working: Working, offered: readonly MainOperationName[], phase: Phase): ToolDefinition[] {
  const { tools: wanted = 'all' } = phase;
  if (wanted === 'none') return [];
  const names = wanted === 'all' ? offered : offered.filter((name) => wanted.includes(name));
  const own = working.ownTools.map(({ name, schema }) => ({
    name: `${ownToolPrefix}${name}`,
    description: ownToolText,
    schema: { ...structureOf(schema), type: 'object' },
  }));
  return [...toolsFor(names, working.deps.contracts), ...own];
}

// -------------------------------------------------------------------------------------------------- the tool calls

/** The calls of a model, with the rules that end a run which goes round in circles (22 section 1.8). */
function createCalls(
  working: Working,
  offered: readonly MainOperationName[],
  { waitAfter, noProgressSeconds, noModel = 'wait', handleExtraTool: extraHandler }: Conversation,
) {
  const { deps, session, base } = working;
  const made: string[] = [];
  const refused = new Map<string, number>();
  const names = new Set<string>(offered);
  const isSubagent = agentType(base).level === 'subagent';
  const as = { type: base, runId: session.runId, operations: offered };

  /** Why the run may not make this call, or null. */
  function refusalOf(operation: string, input: unknown): string | null {
    if (!isMainOperation(operation) || !names.has(operation))
      return `There is no tool ${operation} in this run.`;
    const may = mayCallNow(session.run.safety, operation, session.readOutside);
    if (!may.ok) return may.why;
    const hosts = hostsRefused(session.run.safety, operation, input);
    if (hosts.length === 0) return null;
    return `This run may not open ${hosts.join(', ')}. It reads only the hosts of its product or its venue.`;
  }

  async function perform(
    key: string,
    name: string,
    givenInput: unknown,
  ): Promise<{ outcome: ToolOutcome; mark: string }> {
    if (extraHandler !== undefined) {
      const handled = await extraHandler(key, name, givenInput);
      if (handled !== null) return { outcome: handled, mark: fingerprint(name, givenInput) };
    }
    if (name.startsWith(ownToolPrefix)) return ownCall(key, name.slice(ownToolPrefix.length), givenInput);
    const operation = operationOf(name);
    const { input, confirm } = isMainOperation(operation)
      ? inputOf(operation, givenInput)
      : { input: (givenInput ?? {}) as Record<string, unknown>, confirm: false };
    const why = refusalOf(operation, input);
    const mark = fingerprint(operation, { input, confirm });
    let outcome = await session.callOperation(key, {
      operation,
      input,
      confirm,
      as,
      ...(why === null ? {} : { refused: why }),
    });
    const { answer } = outcome;
    if (operation === 'run.start' && outcome.childRunId !== null)
      outcome = await handOff(deps, session, key, outcome);
    else if (answer?.status === 'pending_approval') outcome = await approvalOf(key, outcome, answer.approval);
    else if (answer !== null && answer.status !== 'refused' && waitAfter !== undefined) {
      const wait = waitAfter(operation, input, answer);
      if (wait !== null) outcome = await eventOf(key, outcome, wait);
    }
    return { outcome, mark };
  }

  /** The Operator stands until the person answers. A supervisor notes the wait and goes on with everything else. */
  async function approvalOf(
    key: string,
    outcome: ToolOutcome,
    approval: { readonly id: string; readonly expires_at: string },
  ): Promise<ToolOutcome> {
    const wait = { what: 'approval', record: { kind: 'approval', id: approval.id } } as const;
    const until = new Date(approval.expires_at);
    if (!isSubagent) {
      await session.noteWait(`${key}:approval`, wait, until);
      return outcome;
    }
    const { timedOut, found } = await session.wait(`${key}:approval`, wait, until);
    const state = timedOut ? 'timed out' : found.state;
    return { ...outcome, text: `${outcome.text}\n\n${JSON.stringify({ approval: { ...found, state } })}` };
  }

  async function eventOf(
    key: string,
    outcome: ToolOutcome,
    wait: NonNullable<ReturnType<WaitAfter>>,
  ): Promise<ToolOutcome> {
    const { events, record, also, most_seconds: seconds } = wait;
    const ms = seconds === undefined ? longestWaitMs : seconds * 1000;
    const { timedOut, found } = await session.wait(
      `${key}:event`,
      {
        what: 'event',
        events,
        record,
        ...(also === undefined ? {} : { also }),
        after: outcome.answer?.event ?? 0,
      },
      new Date(deps.clock.now().getTime() + ms),
    );
    return {
      ...outcome,
      text: `${outcome.text}\n\n${JSON.stringify(timedOut ? { waited: 'timed out' } : { waited: found })}`,
    };
  }

  /** What the organization's own server answers is text from outside, all of it. */
  async function ownCall(
    key: string,
    tool: string,
    given: unknown,
  ): Promise<{ outcome: ToolOutcome; mark: string }> {
    const { ownServer } = deps;
    const { ownServerUrl: url } = working;
    const input = (given ?? {}) as Record<string, unknown>;
    const outcome = await session.callOther(key, `${ownToolPrefix}${tool}`, input, async () => {
      if (ownServer === null || url === null || !working.ownTools.some(({ name }) => name === tool)) {
        return { text: `There is no tool ${tool} in this run.`, outside: false, signs: [], isError: true };
      }
      const { fenced, signs } = fencer();
      const read_at = deps.clock.now().toISOString();
      try {
        const text = await ownServer.call(url, tool, input);
        const block = fenced({ from: 'own MCP server', source: `${url} ${tool}`, read_at, text });
        return { text: block, outside: true, signs: signs(), isError: false };
      } catch (error) {
        // What a server says of its own fault is its text too.
        const text = fenced({
          from: 'own MCP server',
          source: `${url} ${tool}`,
          read_at,
          text: (error as Error).message,
        });
        return { text, outside: true, signs: signs(), isError: true };
      }
    });
    return { outcome, mark: fingerprint(tool, input) };
  }

  return {
    async make(key: string, name: string, given: unknown): Promise<ToolOutcome> {
      const { outcome, mark } = await perform(key, name, given);
      made.push(mark);
      if (outcome.isError) {
        const times = (refused.get(mark) ?? 0) + 1;
        refused.set(mark, times);
        if (times >= runLimits.same_refused_call)
          throw failRun(`${operationOf(name)} was refused twice for the same call`);
      }
      const inARow = made.slice(-runLimits.identical_calls_in_a_row);
      if (inARow.length === runLimits.identical_calls_in_a_row && inARow.every((one) => one === mark)) {
        throw failRun(
          `It made the same call ${runLimits.identical_calls_in_a_row} times in a row: ${operationOf(name)}`,
        );
      }
      if (made.filter((one) => one === mark).length === runLimits.identical_calls_in_a_row) {
        const recent = session
          .steps()
          .filter(({ kind, state }) => state === 'done' && (kind === 'tool_call' || kind === 'handoff'))
          .slice(-20)
          .map((step, index) => `${index + 1}. ${step.name} ${fingerprint(step.name, step.input.input)}`);
        const material = `The last calls of the run, each with a mark of its input:\n${recent.join('\n')}`;
        const { choice } = await session.judge(`${key}:repeats`, 'run_repeats_itself', material, {
          noModel,
          byCode: true,
        });
        if (choice === 'stop') throw failRun('It repeated itself');
      }
      return outcome;
    },
    /** Ends a run that finished nothing for too long, such as an Operator before a page that does not move. */
    checkProgress(turn: number): void {
      if (noProgressSeconds === undefined || turn === 0) return;
      const done = session.steps().filter(({ state, finishedAt }) => state === 'done' && finishedAt !== null);
      const moved =
        done.findLast(({ kind, output }) => kind !== 'model_call' && output?.is_error !== true) ?? done[0];
      // The time that no worker had the run is no fault of the run.
      const from = Math.max(moved?.finishedAt?.getTime() ?? 0, session.openedAt.getTime());
      const since = deps.clock.now().getTime() - from;
      if (moved !== undefined && since > noProgressSeconds * 1000) {
        throw failRun(`It made no progress for ${noProgressSeconds} seconds`);
      }
    },
  };
}

// -------------------------------------------------------------------------------------------------- the results

export function shapesOf(results: Readonly<Record<string, ResultDefinition>>): Record<string, OutputShape> {
  const shapes: Record<string, OutputShape> = {};
  for (const [name, { schema, tokens = runLimits.result_tokens }] of Object.entries(results)) {
    shapes[name] = shapeOf(withCeiling(schema, tokens));
  }
  return shapes;
}

/**
 * Records the results, and answers the names of those that were. A subagent changes nothing: the calls are made as
 * the product's supervisor, or as the Orchestrator where that one started the run (22 section 1.4).
 */
export async function recordResults(
  working: Working,
  results: Readonly<Record<string, ResultDefinition>>,
  values: Readonly<Record<string, unknown>>,
): Promise<string[]> {
  const { session, about, base } = working;
  // What a replay finds is for the person who made it.
  if (session.run.sourceKind === 'replay') return [];
  const as = await recorderOf();
  const recorded: string[] = [];
  for (const [name, value] of Object.entries(values)) {
    const { record } = results[name] ?? {};
    if (record === undefined) continue;
    await record(value, about, kitFor(session, `record:${name}`, as, true), values);
    recorded.push(name);
  }
  return recorded;

  async function recorderOf() {
    const { parentRunId, productId, runId, orgId } = about;
    if (agentType(base).level !== 'subagent') return fullReach(base, runId);
    const parent =
      parentRunId === null ? null : await session.job((call) => readRun(call.trx, orgId, parentRunId));
    if (parent?.agentType === 'supervisor' || parent?.agentType === 'orchestrator') {
      return fullReach(parent.agentType, parent.id);
    }
    return fullReach(productId === null ? 'orchestrator' : 'supervisor', runId);
  }
}
