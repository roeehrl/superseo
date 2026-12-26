/** The one thing a person can do now to move a date, or to let what stopped go on. Chapter 28 section 6. */
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { Move } from './types.ts';

const move = (words: string, operation: MainOperationName | null, kind?: string, id?: string): Move => ({
  words,
  operation,
  record: kind === undefined || id === undefined ? null : { kind, id },
});

export const moves = {
  renewStanding: (id: string) =>
    move('Renew the standing approval.', 'standing.renew', 'standing_approval', id),
  giveStanding: (id: string) =>
    move('Give the standing approval that is proposed for it.', 'standing.give', 'standing_approval', id),
  resumeStanding: (id: string) =>
    move(
      'Look at why the standing approval paused, and resume it.',
      'standing.resume',
      'standing_approval',
      id,
    ),
  proposeStanding: () => move('Give a standing approval for it.', 'standing.propose'),
  approve: (id: string) => move('Answer the request that waits.', 'approval.give', 'approval', id),
  approveTask: (id: string) => move('Give your yes when it is asked for.', 'approval.give', 'task', id),
  setBudget: (id: string) => move('Raise the budget.', 'budget.set', 'budget', id),
  reconnect: (id: string, name: string) =>
    move(`Connect ${name} again.`, 'connection.reconnect', 'connection', id),
  connect: (name: string) => move(`Connect ${name}.`, 'connection.connect'),
  resumeConnection: (id: string, name: string) =>
    move(`Resume the connection to ${name}.`, 'connection.resume', 'connection', id),
  signIn: (id: string, handle: string) =>
    move(`Sign in again as ${handle}.`, 'browser.session_open', 'account', id),
  resumeAccount: (id: string, handle: string) =>
    move(`Resume the account ${handle}.`, 'account.resume', 'account', id),
  resumeMailbox: (id: string, address: string) =>
    move(`Look at why ${address} stopped, and resume it.`, 'outreach.mailbox_resume', 'mailbox', id),
  checkMailbox: (id: string, address: string) =>
    move(`Mend the checks of ${address}.`, 'outreach.mailbox_check', 'mailbox', id),
  resumeSequence: (id: string, name: string) =>
    move(`Look at why "${name}" stopped, and resume it.`, 'outreach.sequence_resume', 'sequence', id),
  resumePlace: (id: string, name: string) =>
    move(`Take the pause off ${name}.`, 'venue.override_set', 'venue', id),
  readRules: (id: string, name: string) =>
    move(`Read the rules of ${name} and say what they are.`, 'venue.report', 'venue', id),
  letPost: (id: string, name: string) =>
    move(`Switch on that the platform posts on ${name} as you.`, 'venue.autopost_set', 'venue', id),
  resumeOutbound: () => move('Resume outbound work.', 'org.outbound_resume'),
  resumeProduct: (id: string, name: string) => move(`Resume ${name}.`, 'product.resume', 'product', id),
  askSupport: () => move('The platform stopped it. Ask support.', null),
  decide: (kind: 'campaign' | 'plan_item' | 'audience', id: string) =>
    kind === 'campaign'
      ? move('Confirm the campaign, or discard it.', 'campaign.confirm', kind, id)
      : kind === 'plan_item'
        ? move('Accept the plan item, or dispute it.', 'plan.item_accept', kind, id)
        : move('Confirm the audience.', 'audience.confirm', kind, id),
  releasePrompts: (id: string) =>
    move('Read the set of prompts and release it.', 'sample.set_release', 'prompt_set', id),
  doTask: (id: string) => move('Do the step that it waits for.', 'task.complete', 'task', id),
} as const;
