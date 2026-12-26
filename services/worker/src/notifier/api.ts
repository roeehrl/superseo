/** What the notifier takes of the API server beyond `src/api.ts`: its mail service and the approver rule. */
export {
  createResendMailer,
  endsMailTo,
  isWorthRetry,
  type Mailer,
  sendInvitation,
  sendStaffInvitation,
} from '@superseo/api/auth';
export type { EventRow } from '@superseo/api/hub';
export {
  mayNotApprove,
  type NeedsYes,
  readScope,
  scopeSentence,
  standsBehind,
} from '@superseo/api/release';
