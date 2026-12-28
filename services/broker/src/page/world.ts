/**
 * Asks something of a page in a world of the broker's own, where the page's scripts see nothing and change
 * nothing of the question. No secret ever goes through here.
 */
import type { Cdp } from '../chrome/cdp.ts';
import { type Found, type Kit, makeKit } from './in-page.ts';

/** One element: the process that draws it, its frame, and its number there. */
export interface NodeRef {
  readonly session: string;
  readonly frame: string;
  readonly node: number;
}
export interface FrameRef {
  readonly session: string;
  readonly frame: string;
}
type Work<Args extends unknown[], Result> = (kit: Kit, ...args: Args) => Result;
type Elements<Nodes> = { [Index in keyof Nodes]: HTMLElement };

const source = (work: unknown) =>
  `function (...args) { const kit = (${String(makeKit)})(); return (${String(work)})(kit, ...args); }`;

export function createWorld(cdp: Cdp) {
  const contextOf = async ({ session, frame }: FrameRef) => {
    const params = { frameId: frame, worldName: 'broker' };
    return (await cdp.send('Page.createIsolatedWorld', params, session)).executionContextId;
  };
  const release = (objectId: string | undefined, session: string) => {
    if (objectId === undefined) return;
    void cdp.send('Runtime.releaseObject', { objectId }, session).catch(() => {});
  };

  async function run<Args extends unknown[], Result>(
    frame: FrameRef,
    work: Work<Args, Result>,
    ...args: Args
  ): Promise<Result> {
    const executionContextId = await contextOf(frame);
    const { result, exceptionDetails } = await cdp.send(
      'Runtime.callFunctionOn',
      {
        functionDeclaration: source(work),
        executionContextId,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      },
      frame.session,
    );
    if (exceptionDetails !== undefined) throw new Error('The page could not be asked');
    return result.value as Result;
  }

  /** The same with elements of one frame as the first arguments. */
  async function withNodes<Nodes extends readonly [NodeRef, ...NodeRef[]], Args extends unknown[], Result>(
    nodes: Nodes,
    work: (kit: Kit, ...args: [...Elements<Nodes>, ...Args]) => Result,
    ...args: Args
  ): Promise<Result> {
    const [{ session }] = nodes;
    const executionContextId = await contextOf(nodes[0]);
    const objects: string[] = [];
    try {
      for (const { node } of nodes) {
        const params = { backendNodeId: node, executionContextId };
        const { object } = await cdp.send('DOM.resolveNode', params, session);
        if (object.objectId === undefined) throw new Error('The element is gone');
        objects.push(object.objectId);
      }
      const { result, exceptionDetails } = await cdp.send(
        'Runtime.callFunctionOn',
        {
          functionDeclaration: source(work),
          executionContextId,
          arguments: [...objects.map((objectId) => ({ objectId })), ...args.map((value) => ({ value }))],
          returnByValue: true,
        },
        session,
      );
      if (exceptionDetails !== undefined) throw new Error('The element could not be asked');
      return result.value as Result;
    } finally {
      for (const objectId of objects) release(objectId, session);
    }
  }

  /** Elements that the page is asked to name, with what it says of each. */
  const find = <Facts>(frame: FrameRef, work: (kit: Kit) => Found<Facts>) => search<Facts>(frame, work, null);
  /** The same, by where they stand from another one. */
  const findNear = <Facts>(near: NodeRef, work: (kit: Kit, element: HTMLElement) => Found<Facts>) =>
    search<Facts>({ session: near.session, frame: near.frame }, work, near);

  async function search<Facts>(
    frame: FrameRef,
    work: unknown,
    near: NodeRef | null,
  ): Promise<{ ref: NodeRef; facts: Facts }[]> {
    const { session } = frame;
    const executionContextId = await contextOf(frame);
    const held: string[] = [];
    const call = async (functionDeclaration: string, given: object[], returnByValue: boolean) => {
      const answer = await cdp.send(
        'Runtime.callFunctionOn',
        { functionDeclaration, executionContextId, arguments: given, returnByValue },
        session,
      );
      if (answer.exceptionDetails !== undefined) throw new Error('The page could not be asked');
      if (answer.result.objectId !== undefined) held.push(answer.result.objectId);
      return answer.result;
    };
    try {
      const first: object[] = [];
      if (near !== null) {
        const params = { backendNodeId: near.node, executionContextId };
        const { object } = await cdp.send('DOM.resolveNode', params, session);
        if (object.objectId === undefined) throw new Error('The element is gone');
        held.push(object.objectId);
        first.push({ objectId: object.objectId });
      }
      const found = await call(source(work), first, false);
      const facts = (await call('(found) => found.facts', [found], true)).value as Facts[];
      const list = await call('(found) => found.nodes', [found], false);
      const refs = await Promise.all(
        facts.map(async (one, index) => {
          const element = await call('(list, index) => list[index]', [list, { value: index }], false);
          const { node } = await cdp.send(
            'DOM.describeNode',
            { objectId: element.objectId as string },
            session,
          );
          return { ref: { ...frame, node: node.backendNodeId }, facts: one };
        }),
      );
      return refs;
    } finally {
      for (const objectId of held) release(objectId, session);
    }
  }
  return { run, withNodes, find, findNear };
}
export type World = ReturnType<typeof createWorld>;
