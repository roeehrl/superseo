/**
 * The open tabs of a person, and what an agent asks of them. Chapter 01 section 11, chapter 18b section 4.6.
 *
 * A tab is a view of one person, in one app and one organization: a login that is bound to an organization
 * does not reach a tab that shows another. The tabs are kept in Redis. What was last reported is all that is
 * kept, never what a page shows, and a tab that says nothing for a minute is gone.
 */
import type { Server } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Redis } from 'ioredis';
import { callerKey } from '../pipeline/who.ts';
import { createBell } from './bell.ts';
import { busOf, channelOn, channels } from './bus.ts';

/** What a page answers to an intent, and the two that the server answers for it. */
export const intentAnswers = [
  'ok',
  'held',
  'stopped',
  'not_found',
  'forbidden',
  'unsupported',
  'no_view',
  'timeout',
] as const;
export type IntentAnswer = (typeof intentAnswers)[number];

export interface ViewOwner {
  readonly server: Server;
  readonly orgId: string | null;
  readonly identityId: string;
}

export interface ViewState {
  readonly screen: string;
  readonly params: Readonly<Record<string, string>>;
  /** In front, and not hidden behind another tab. */
  readonly focused: boolean;
  /** It holds unsaved edits. */
  readonly dirty: boolean;
}

export interface ViewLink {
  /** Whose link it is: the agent login or the script's token. */
  readonly agent: string;
  /** What the bar says. */
  readonly name: string;
  readonly login_id: string | null;
  readonly linked_at: string;
}

export interface View extends ViewState {
  readonly id: string;
  readonly reported_at: string;
  readonly focused_at: string | null;
  readonly link: ViewLink | null;
  /** The person pressed Stop showing in this tab. The work goes on (D43). */
  readonly stopped: boolean;
}

/** What comes over the stream of a tab. */
export type PageMessage =
  | {
      readonly type: 'intent';
      readonly view_id: string;
      readonly intent: {
        readonly id: string;
        readonly kind: 'show' | 'mark' | 'clear' | 'look';
        readonly body: Readonly<Record<string, unknown>>;
        readonly agent: { readonly name: string; readonly login_id: string | null };
      };
    }
  /** The bar appears, changes or goes: an agent linked to the tab, left it, or was stopped in it. */
  | {
      readonly type: 'view';
      readonly view_id: string;
      readonly link: ViewLink | null;
      readonly stopped: boolean;
    };

export interface PostedAnswer {
  readonly answer: Exclude<IntentAnswer, 'no_view' | 'timeout'>;
  /** The state after it, what a `look` read, the marks that were not found, or why it holds still. */
  readonly result?: Readonly<Record<string, unknown>>;
}

export interface Views {
  /** `gui.view_register`. The page opens its stream with `?view=<id>` next. */
  register(owner: ViewOwner, id: string, state: ViewState): Promise<View>;
  /** `gui.view_state_put`. Null when the view is gone: the page registers again. */
  report(owner: ViewOwner, id: string, state: ViewState): Promise<View | null>;
  /** Says that the tab is still there. The stream does it. */
  touch(owner: ViewOwner, id: string): Promise<void>;
  /** The open tabs, the one in front first. */
  list(owner: ViewOwner): Promise<View[]>;
  get(owner: ViewOwner, id: string): Promise<View | null>;
  /** `gui.link_set`: to the tab in front, with no prompt (D42). Null when no tab is open. */
  link(owner: ViewOwner, caller: ApiCaller): Promise<View | null>;
  /** `gui.link_remove`, by the agent for its own link, or by the person for the tab. Answers the tabs. */
  unlink(owner: ViewOwner, of: { caller: ApiCaller } | { viewId: string }): Promise<string[]>;
  /** `gui.showing_stop` and `gui.showing_resume`. Null when the view is gone. */
  stop(owner: ViewOwner, id: string, stopped: boolean): Promise<View | null>;
  /**
   * `gui.view_result_post`. True when the answer was taken: only then the page acts. False when the time was
   * up or the intent was answered already, and then nothing moves.
   */
  answer(owner: ViewOwner, viewId: string, intentId: string, posted: PostedAnswer): Promise<boolean>;
  /** Hands an intent to the tab that the agent is linked to, and waits for its answer. */
  intend(
    owner: ViewOwner,
    caller: ApiCaller,
    intent: { id: string; kind: 'show' | 'mark' | 'clear' | 'look'; body: Readonly<Record<string, unknown>> },
  ): Promise<{ view: View | null; answer: IntentAnswer; result: Readonly<Record<string, unknown>> | null }>;
}

const goneAfter = 60_000;
const keyLasts = 86_400_000;
/** An intent "expires in a few seconds". */
export const intentLasts = 5_000;

export const ownerOf = (caller: ApiCaller): ViewOwner | null =>
  'identityId' in caller
    ? { server: caller.server, orgId: caller.orgId, identityId: caller.identityId }
    : null;

/** Takes an answer if the intent of that tab still waits for one, and wakes the one who waits. */
const takeAnswer = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL')
redis.call('PUBLISH', ARGV[3], 'answered')
return 1`;

/**
 * Links the tab in one step, only when it has no link yet. Also removes any older link of the same agent
 * on another tab of this person so the agent always holds at most one link.
 * Returns {'gone'} if the tab vanished, {'held', json} if already linked, or {'taken', ...removedViewIds}.
 */
const takeLink = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then return {'gone'} end
local held = redis.call('HGET', KEYS[1], ARGV[2])
if held then return {'held', held} end
local left = {}
local all = redis.call('HGETALL', KEYS[1])
for i = 1, #all, 2 do
  local field = all[i]
  if string.sub(field, 1, 5) == 'link:' and field ~= ARGV[2] then
    local ok, data = pcall(cjson.decode, all[i + 1])
    if ok and data.agent == ARGV[4] then
      redis.call('HDEL', KEYS[1], field)
      table.insert(left, string.sub(field, 6))
    end
  end
end
redis.call('HSET', KEYS[1], ARGV[2], ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[5])
return {'taken', unpack(left)}`;

export function createViews(parts: { redis: Redis; clock: Clock }): Views {
  const { redis, clock } = parts;
  const bus = busOf(redis);
  // One field for each thing that somebody else writes, so that two writers never undo each other.
  const keyOf = ({ server, orgId, identityId }: ViewOwner) =>
    `hub:views:${server}:${orgId ?? 'platform'}:${identityId}`;
  const now = () => clock.now().toISOString();

  async function put(owner: ViewOwner, fields: Record<string, string>): Promise<void> {
    const key = keyOf(owner);
    await redis.hset(key, fields);
    await redis.pexpire(key, keyLasts);
  }
  const drop = async (owner: ViewOwner, id: string): Promise<void> => {
    await redis.hdel(keyOf(owner), `state:${id}`, `seen:${id}`, `front:${id}`, `link:${id}`, `stopped:${id}`);
  };

  async function list(owner: ViewOwner): Promise<View[]> {
    const all = await redis.hgetall(keyOf(owner));
    const views: View[] = [];
    for (const [field, text] of Object.entries(all)) {
      if (!field.startsWith('state:')) continue;
      const id = field.slice('state:'.length);
      const seen = all[`seen:${id}`];
      if (seen === undefined || clock.now().getTime() - new Date(seen).getTime() > goneAfter) {
        await drop(owner, id);
        continue;
      }
      const link = all[`link:${id}`];
      views.push({
        id,
        ...(JSON.parse(text) as ViewState & { reported_at: string }),
        focused_at: all[`front:${id}`] ?? null,
        link: link === undefined ? null : (JSON.parse(link) as ViewLink),
        stopped: all[`stopped:${id}`] === '1',
      });
    }
    const order = (view: View) => `${view.focused ? 1 : 0} ${view.focused_at ?? ''} ${view.reported_at}`;
    return views.sort((a, b) => (order(a) < order(b) ? 1 : -1));
  }
  const get = async (owner: ViewOwner, id: string): Promise<View | null> =>
    (await list(owner)).find((view) => view.id === id) ?? null;

  async function save(owner: ViewOwner, id: string, state: ViewState): Promise<View> {
    const { screen, params, focused, dirty } = state;
    const at = now();
    await put(owner, {
      [`state:${id}`]: JSON.stringify({ screen, params, focused, dirty, reported_at: at }),
      [`seen:${id}`]: at,
      ...(focused ? { [`front:${id}`]: at } : {}),
    });
    const view = await get(owner, id);
    if (view === null) throw new Error('A view that was just saved is gone');
    return view;
  }

  const tell = ({ server, orgId, identityId }: ViewOwner, message: PageMessage): Promise<void> =>
    bus.publish(channels.page(server, orgId, identityId), JSON.stringify(message));
  async function tellBar(owner: ViewOwner, id: string): Promise<View | null> {
    const view = await get(owner, id);
    if (view !== null) {
      await tell(owner, { type: 'view', view_id: id, link: view.link, stopped: view.stopped });
    }
    return view;
  }

  return {
    register: save,
    report: async (owner, id, state) => ((await get(owner, id)) === null ? null : save(owner, id, state)),
    async touch(owner, id) {
      if (await redis.hexists(keyOf(owner), `state:${id}`)) await put(owner, { [`seen:${id}`]: now() });
    },
    list,
    get,

    async link(owner, caller) {
      const [front] = await list(owner);
      if (front === undefined) return null;
      const agent = callerKey(caller);
      const link: ViewLink = {
        agent,
        name:
          caller.kind === 'person_agent' ? caller.clientName : 'name' in caller ? caller.name : 'An agent',
        login_id: caller.kind === 'person_agent' ? caller.loginId : null,
        linked_at: now(),
      };
      // Take the tab only if unlinked, and drop any older link of this agent in the same atomic step.
      const [status, ...rest] = (await redis.eval(
        takeLink,
        1,
        keyOf(owner),
        `state:${front.id}`,
        `link:${front.id}`,
        JSON.stringify(link),
        agent,
        String(keyLasts),
      )) as string[];
      if (status === 'gone') return null;
      if (status === 'held') {
        const held = rest[0];
        if (held === undefined) return null;
        return { ...front, link: JSON.parse(held) as ViewLink };
      }
      for (const viewId of rest) await tellBar(owner, viewId);
      return tellBar(owner, front.id);
    },

    async unlink(owner, of) {
      const ended = (await list(owner)).filter(
        (view) =>
          view.link !== null &&
          ('viewId' in of ? view.id === of.viewId : view.link.agent === callerKey(of.caller)),
      );
      for (const view of ended) {
        await redis.hdel(keyOf(owner), `link:${view.id}`);
        await tellBar(owner, view.id);
      }
      return ended.map((view) => view.id);
    },

    async stop(owner, id, stopped) {
      if ((await get(owner, id)) === null) return null;
      if (stopped) await put(owner, { [`stopped:${id}`]: '1' });
      else await redis.hdel(keyOf(owner), `stopped:${id}`);
      return tellBar(owner, id);
    },

    async answer(owner, viewId, intentId, posted) {
      // The key names the tab, so nobody answers for a tab that is not theirs.
      const waits = `open ${keyOf(owner)} ${viewId}`;
      const taken = await redis.eval(
        takeAnswer,
        1,
        channels.intent(intentId),
        waits,
        JSON.stringify({ answer: posted.answer, result: posted.result ?? null }),
        channelOn(redis, channels.intent(intentId)),
      );
      return Number(taken) === 1;
    },

    async intend(owner, caller, intent) {
      const agent = callerKey(caller);
      const view = (await list(owner)).find((open) => open.link?.agent === agent) ?? null;
      if (view?.link == null) return { view: null, answer: 'no_view', result: null };
      if (view.stopped) return { view, answer: 'stopped', result: null };
      const key = channels.intent(intent.id);
      const bell = createBell(clock);
      const leave = await bus.subscribe(key, () => bell.ring());
      try {
        await redis.set(key, `open ${keyOf(owner)} ${view.id}`, 'PX', intentLasts + 5_000);
        const stop = new AbortController();
        const waiting = bell.wait(intentLasts, stop.signal);
        try {
          await tell(owner, {
            type: 'intent',
            view_id: view.id,
            intent: { ...intent, agent: { name: view.link.name, login_id: view.link.login_id } },
          });
          await waiting;
        } finally {
          stop.abort();
          await waiting;
        }
        // Read and gone in one step: an answer that comes now is too late, and its page does not move.
        const left = await redis.getdel(key);
        if (left === null || left.startsWith('open ')) return { view, answer: 'timeout', result: null };
        const { answer, result } = JSON.parse(left) as Required<PostedAnswer>;
        return { view, answer, result };
      } finally {
        leave();
      }
    },
  };
}
