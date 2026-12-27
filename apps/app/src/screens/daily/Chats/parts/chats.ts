/** The records of the chats, and how the runs of a thread belong to its messages. */
import type { DataOf, InputOf } from '@superseo/screens/define';

export type Row = DataOf<'main', 'chat.thread_list'>['items'][number];
export type Thread = DataOf<'main', 'chat.thread_get'>;
export type Message = Thread['messages'][number];
export type Run = Thread['runs'][number];
export type Agent = DataOf<'main', 'agent.list'>['items'][number];
type AgentType = NonNullable<InputOf<'main', 'chat.thread_open'>['agent_type']>;

/** What is about a run, an agent or a standing approval changes the page. A thread has no events of its own. */
export const runEvents = ['run.*', 'pause.*', 'budget.*'] as const;

/** The subagents of chapter 22 section 1. A thread with one of them is offered in Power mode. */
export const subagents = {
  learner: 'chats.agent.learner',
  researcher: 'chats.agent.researcher',
  auditor: 'chats.agent.auditor',
  planner: 'chats.agent.planner',
  listener: 'chats.agent.listener',
  drafter: 'chats.agent.drafter',
  reviewer: 'chats.agent.reviewer',
  outreach: 'chats.agent.outreach',
  sorter: 'chats.agent.sorter',
  analyst: 'chats.agent.analyst',
  operator: 'chats.agent.operator',
} as const satisfies Record<Exclude<AgentType, 'orchestrator' | 'supervisor' | 'custom'>, string>;
export type Subagent = keyof typeof subagents;

/** A run that writes now: the composer offers Stop. One that waits for a person holds nobody back. */
export const isWriting = ({ state }: Run): boolean => state === 'queued' || state === 'running';

export interface Turn {
  readonly message: Message;
  /** The run whose work stands under it: its own, or the one that answers it while no answer is there. */
  readonly run: Run | null;
}

/** A run is named on the message it answers and on the answer. It stands under the answer once there is one. */
export function turnsOf({ messages, runs }: Pick<Thread, 'messages' | 'runs'>): Turn[] {
  const answered = new Map(
    messages.flatMap(({ author, run_id, id }) =>
      author === 'agent' && run_id !== null ? [[run_id, id]] : [],
    ),
  );
  return messages.map((message) => {
    const run = runs.find(({ id }) => id === message.run_id);
    if (run === undefined) return { message, run: null };
    const at = answered.get(run.id);
    return { message, run: at === undefined || at === message.id ? run : null };
  });
}
