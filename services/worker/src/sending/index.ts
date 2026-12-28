/** How something leaves the platform. Chapter 19 section 7, chapter 25 section 6. */
export { buildAgain, payloadBuilders } from './builders.ts';
export {
  type Carrier,
  type Item,
  type Left,
  leave,
  type ProviderWrite,
  type Sending,
} from './leave.ts';
export { type Mail, mailCarrier, type SentMail, storeMailText } from './mail.ts';
export { type Placed, recordSent } from './placement.ts';
export { type OrgCall, type OwnWrite, refuseWrite, writeOnce } from './write-once.ts';
