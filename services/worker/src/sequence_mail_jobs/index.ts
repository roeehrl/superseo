/** The mail of a sequence and the checks of its mailbox: `send.sequence_message` and `mail.check_sending`. */
export { checkSending, sayNotRun } from './checks.ts';
export { DnsUnreadableError } from './dns.ts';
export { countSent, pauseAtLimit } from './health.ts';
export { putOffADay, sendNext } from './send.ts';
