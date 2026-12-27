/**
 * What the groups `event` and `notification` share, and what others may use of them.
 *
 *   reader.ts        the caller as the reader of their notices: language, time zone, own times
 *   notices.ts       the notices that reached a person, and how one is shown
 *   may-act.ts       who may act on the thing of a notice, and so may leave it
 *   left.ts          "Leave it until": the moment it ends, and who left the notice of a record
 *   records.ts       the record of a notice: how it stands, and the page that shows it
 *   words.ts         what a notice says in the app
 *   deliveries.ts    what was sent to whom, and what became of it
 *   switches.ts      each event against each channel, with the last channel of a stop locked
 *   schedule.ts      quiet hours, the digest and the review day
 *   devices.ts       the devices of a person
 *   push-address.ts  where a push may go
 *   event-names.ts   the names by which events are asked for
 *   webhooks.ts      webhooks and their deliveries as `Data` shows them
 */

export { deliveryState, showNoticeDeliveries } from './deliveries.ts';
export { type Device, ownIdentity, ownSession, showDevices } from './devices.ts';
export { eventNameProblem, webhookEventProblem } from './event-names.ts';
export { type LeftUntil, leaveUntil, leftUntilOf } from './left.ts';
export { mayNotAct } from './may-act.ts';
export {
  countNotices,
  endStates,
  isOpenNotice,
  markRead,
  type ReachedNotice,
  reachedNotices,
  showNotices,
} from './notices.ts';
export { pushTargetProblem } from './push-address.ts';
export { reachedRow } from './reach.ts';
export { type NoticeReader, ownMembership, readReader } from './reader.ts';
export { type NoticePage, type NoticeRecord, type NoticeRow, recordsOf } from './records.ts';
export { moveDigest, showSchedule, type Weekday, weekdays } from './schedule.ts';
export { carries, type NoticeRuleRow, readRules, type SwitchableChannel, showSwitches } from './switches.ts';
export {
  findWebhook,
  hostOf,
  missedAfterOf,
  showDeliveries,
  showWebhook,
  showWebhooks,
  type Webhook,
  type WebhookDelivery,
} from './webhooks.ts';
export { type NoticeText, noticeText } from './words.ts';
