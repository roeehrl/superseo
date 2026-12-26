/** What the parity test knows of both servers: chapter 26 section 3. */
import type { Server } from '@superseo/api-contract/ops';
import { adminOperations, mainOperations, type OperationEntry } from '@superseo/api-contract/registry';

export const registries: Readonly<Record<Server, readonly OperationEntry[]>> = {
  main: mainOperations,
  admin: adminOperations,
};
export const servers = ['main', 'admin'] as const;

/** The six `never` lines of standing approvals and of the two switches on an account and a place. */
export const personOnly = [
  'standing.give',
  'standing.decline',
  'standing.renew',
  'standing.resume',
  'venue.autopost_set',
  'account.code_source_set',
];
/** The five lines that can answer `released`, and the seven that always wait for a person. */
export const canRelease = [
  'approval.request',
  'browser.act',
  'outreach.note_send',
  'outreach.sequence_start',
  'thread.reply_send',
];
export const alwaysWaits = [
  'billing.cancel',
  'billing.plan_change',
  'org.data_delete',
  'org.delete',
  'sample.set_release',
  'store.experiment_start',
  'store.experiment_stop',
];
/** The five lines that only a person's own coding agent holds, and no agent of the platform. */
export const notForPlatformAgents = [
  'decision.undo',
  'notification.snooze',
  'settings.backup_person_set',
  'settings.default_wait_set',
  'weekly.close',
];
