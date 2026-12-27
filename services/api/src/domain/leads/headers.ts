/**
 * What the headers of a message say of it. Whoever wrote the message wrote the headers too, so none of their
 * words goes on: each is told in one of a few words of our own. Chapter 14 sections 8.1 and 9, chapter 24 section 9.
 */
import type { mailHeadersSchema } from '@superseo/api-contract/ops/main/thread';
import type { z } from 'zod';

export type MailHeaders = z.output<typeof mailHeadersSchema>;

/** The kinds of RFC 3834. Any other word but `no` means that a program wrote it. */
const automatic = (value: string): MailHeaders['Auto-Submitted'] => {
  if (value.startsWith('auto-replied')) return 'auto-replied';
  if (value.startsWith('auto-notified')) return 'auto-notified';
  return value.startsWith('no') ? 'no' : 'auto-generated';
};

export function headersOf(stored: unknown): MailHeaders {
  const held = new Map(
    // A mail server may give one twice.
    Object.entries((stored ?? {}) as Record<string, unknown>).map(([name, value]) => [
      name.toLowerCase(),
      (Array.isArray(value) ? value.join(', ') : String(value)).trim().toLowerCase(),
    ]),
  );
  const auto = held.get('auto-submitted') ?? '';
  return {
    ...(auto === '' ? {} : { 'Auto-Submitted': automatic(auto) }),
    ...(/report-type="?delivery-status/.test(held.get('content-type') ?? '')
      ? { 'Content-Type': 'multipart/report; report-type=delivery-status' as const }
      : {}),
    ...((held.get('x-failed-recipients') ?? '') === '' ? {} : { 'X-Failed-Recipients': 'given' as const }),
  };
}

/** Mail that a program wrote. No model reads it: its headers say what it is. */
export function isAutomatic(message: {
  readonly headers: unknown;
  readonly from_address: string | null;
}): boolean {
  const { 'Auto-Submitted': auto, ...report } = headersOf(message.headers);
  return (
    (auto !== undefined && auto !== 'no') ||
    Object.keys(report).length > 0 ||
    /^(?:mailer-daemon|postmaster)@/i.test(message.from_address ?? '')
  );
}
