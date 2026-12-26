/** What the operations, the worker and the notifier use of sign-in, of access and of the platform's mail. */
export { endAccessOfMember, endAccessOfStaff } from './access.ts';
export { invitationPath, linkPath, phoneReturn, signInPath } from './addresses.ts';
export {
  type AcceptContext,
  acceptInvitation,
  cancelInvitation,
  createInvitation,
  type InvitationSeen,
  invitationOf,
  type MailParts,
  type OpenInvitation,
  openInvitations,
  resendInvitation,
  sendInvitation,
  sendStaffInvitation,
} from './invitations.ts';
export { isWorthRetry, type Mail, type Mailer, MailFailed, type MailKind } from './mail/mailer.ts';
export { endsMailTo, type MailFailure, mailFailures } from './mail/report.ts';
export { createResendMailer } from './mail/resend.ts';
export { endSession, type ListedSession, listSessions } from './sessions.ts';
export {
  enableViewAsWriting,
  endViewAs,
  noteViewAsScreen,
  openViewAs,
  startViewAs,
  type ViewAsSession,
  viewAsHistory,
} from './view-as.ts';
