/** Reading the mailboxes: `mail.sync`, `mail.full_check`, `mail.watch_renew` and `collect.google_postmaster`. */

export { type IncomingMail, watchShape } from './mail.ts';
export { askGmail, connectionState, type Mailbox, openMailbox, whileReading } from './mailbox.ts';
export { checkMailbox, readThread, syncMailbox, syncThread } from './reading.ts';
export { type InThread, type Recorded, recordMessage } from './record.ts';
export { judgeSpamRate, type SpamDay, writeSpamRates } from './spam-rate.ts';
