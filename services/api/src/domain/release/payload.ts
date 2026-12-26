/**
 * The canonical form of what goes out, and its hash. Chapter 24 section 7.
 *
 * A payload is JSON with ids and the exact final text: to whom or where, from which account or mailbox, by
 * which route. These keys have a meaning here, and any other key is only hashed:
 *
 *   to          an email: the address it is sent to, or a list of them. What leaves from a mailbox states it
 *               here or in each of its messages, so that the yes is for these addresses and no other
 *   send_at     the time it is to leave, ISO. It may be sent until 24 hours after it
 *   not_after   a sequence: its end, ISO. It may be sent until then
 *   ends_on     a prompt set: its last day, YYYY-MM-DD
 *   people      a sequence: one entry for each person
 *   cap_per_day a sequence: how many new people it starts a day
 *   messages    a sequence: one entry for each send, as the sender builds it again, with its own `to`
 */
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { canonicalJson, hashOf } from '../../pipeline/canonical.ts';

const hour = 3_600_000;
const day = 24 * hour;

/** The SHA-256 of the canonical form, in hexadecimal. It is the hash in `approvals.payload_hash`. */
export const payloadHash = (payload: ReleasePayload): string => hashOf(payload).toString('hex');

/**
 * The hash of a call that the autonomy step caught. The operation is part of it, because two operations can
 * take the same input. It also tells such a row from one that holds a payload.
 */
export const inputHash = (operation: string, input: ReleasePayload): string =>
  hashOf({ operation, input }).toString('hex');

/** What a stored payload is: the item of a `person` line, the input of a caught call, or neither. */
export function storedAs(row: { operation: string; payload: unknown; payload_hash: string }) {
  const payload = row.payload as ReleasePayload;
  if (payloadHash(payload) === row.payload_hash) return 'item' as const;
  if (inputHash(row.operation, payload) === row.payload_hash) return 'input' as const;
  return null;
}

/** What a screen and an answer show of a hash: its first 12 characters, in groups of four. */
export const shownHash = (hash: string): string => hash.slice(0, 12).replace(/(.{4})(?=.)/g, '$1 ');

const timeIn = (payload: ReleasePayload, key: string): Date | null => {
  const value = payload[key];
  if (typeof value !== 'string') return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
};

export interface PayloadTimes {
  readonly send_at: Date | null;
  /** Its own last moment, for a sequence and for a prompt set. */
  readonly ends_at: Date | null;
}

export function timesOf(payload: ReleasePayload): PayloadTimes {
  const lastDay = timeIn(payload, 'ends_on');
  return {
    send_at: timeIn(payload, 'send_at'),
    ends_at: timeIn(payload, 'not_after') ?? (lastDay === null ? null : new Date(lastDay.getTime() + day)),
  };
}

/** Until when an approved payload may be sent: chapter 21 section 8. `from` is the yes, or `leaves_at`. */
export function useBy(payload: ReleasePayload, from: Date): Date {
  const { send_at, ends_at } = timesOf(payload);
  if (ends_at !== null) return ends_at;
  if (send_at !== null) return new Date(Math.max(send_at.getTime(), from.getTime()) + day);
  return new Date(from.getTime() + 72 * hour);
}

/** Whether one message is, whole, one of the `messages` that a payload lists. */
export function holdsMessage(payload: ReleasePayload, message: ReleasePayload): boolean {
  if (!Array.isArray(payload.messages)) return false;
  const wanted = canonicalJson(message);
  return payload.messages.some((held) => canonicalJson(held) === wanted);
}

const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : value == null ? [] : [value];

/** To whom a payload goes: its `to` and that of each of its messages. "Ann <ann@a.example>" is one address. */
export function recipientsOf(payload: ReleasePayload): string[] {
  const messages = listOf(payload.messages).filter(
    (message): message is ReleasePayload => typeof message === 'object' && message !== null,
  );
  const given = [payload, ...messages].flatMap(({ to }) => listOf(to));
  const addresses = given.map((to) => {
    const text = typeof to === 'string' ? to : '';
    return (/<([^<>]*)>\s*$/.exec(text)?.[1] ?? text).trim().toLowerCase();
  });
  return [...new Set(addresses)];
}

export interface Load {
  /** How many the caps count: new people for a sequence, 1 for everything else. */
  readonly units: number;
  readonly per_day: number;
}

export function loadOf(payload: ReleasePayload): Load {
  const people = Array.isArray(payload.people) ? Math.max(payload.people.length, 1) : 1;
  const cap = payload.cap_per_day;
  const perDay = typeof cap === 'number' && cap >= 1 ? Math.floor(cap) : people;
  return { units: people, per_day: Math.min(perDay, people) };
}
