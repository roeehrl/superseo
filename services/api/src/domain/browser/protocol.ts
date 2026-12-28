/**
 * What a handler asks of the broker that holds a session, and what comes back. Chapter 04 section 7 and
 * chapter 23 section 14. The commands are `commands` of @superseo/browser-protocol, which the broker has too.
 *
 * The broker holds every rule again: it compares each address with the allow-list, each field and the
 * control with what was released, and it keeps the pace of the place. It also writes the action log, the
 * step count and the last progress of the session, because it alone knows what the page did.
 */
import { type CommandName, commands } from '@superseo/browser-protocol';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';

export { type RunnerMessage, runnerMessageSchema } from '@superseo/browser-protocol';

type Commands = typeof commands;

/** Sends one command and reads its answer. One that has another shape is a fault, and nothing is believed. */
export async function askBroker<Name extends CommandName>(
  ctx: ReadContext,
  sessionId: string,
  command: Name,
  args: z.input<Commands[Name]['args']>,
): Promise<z.output<Commands[Name]['answer']>> {
  const { args: asked, answer } = commands[command];
  const said = await ctx.browser.command(ctx.port, {
    session_id: sessionId,
    command,
    args: asked.parse(args) as Readonly<Record<string, unknown>>,
  });
  return answer.parse(said) as z.output<Commands[Name]['answer']>;
}
