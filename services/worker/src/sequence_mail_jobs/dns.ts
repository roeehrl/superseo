/**
 * Reading the DNS of a sending domain, for the checks of chapter 14 section 4.2. It is asked over HTTPS at a public
 * resolver and not at the one of the machine, whose cache may hold a record that the person has just corrected.
 *
 * https://developers.google.com/speed/public-dns/docs/doh/json
 */
import { z } from 'zod';
import type { JobContext } from '../context.ts';

export interface DnsReader {
  /** The texts of a name, each joined from its parts. Empty: the name has none. */
  texts(name: string): Promise<string[]>;
  /** The servers that take mail for a name, the most wanted first. Empty: it names none. */
  mailServers(name: string): Promise<string[]>;
}

/** The resolver did not say what stands there. That is no answer of "nothing", and no check fails by it. */
export class DnsUnreadableError extends Error {
  override name = 'DnsUnreadableError';
}

const resolver = 'https://dns.google/resolve';
/** How long one question may take. */
const lastsMs = 10_000;
/** RFC 1035 section 4.1.1, and the numbers of the kinds of record. */
const answered = 0;
const noSuchName = 3;
const kinds = { TXT: 16, MX: 15 } as const;

const answerShape = z.object({
  Status: z.int(),
  Answer: z.array(z.object({ type: z.int(), data: z.string() })).default([]),
});

/** A long text comes in parts, each in quotes. A short one may come without any. */
export function joinText(data: string): string {
  if (!data.startsWith('"')) return data;
  return [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .map(([, part = '']) => part.replaceAll(/\\(.)/g, '$1'))
    .join('');
}

export function dnsReader(ctx: Pick<JobContext, 'fetch' | 'clock' | 'signal'>): DnsReader {
  async function ask(name: string, kind: keyof typeof kinds): Promise<string[]> {
    const over = new AbortController();
    const done = new AbortController();
    void ctx.clock
      .wait(lastsMs, done.signal)
      .then(() => over.abort())
      .catch(() => {});
    try {
      const url = `${resolver}?${new URLSearchParams({ name, type: kind })}`;
      const signal = AbortSignal.any([ctx.signal, over.signal]);
      const response = await ctx.fetch(url, { signal, headers: { accept: 'application/dns-json' } });
      if (!response.ok) throw new DnsUnreadableError(`The resolver answered ${response.status}`);
      const read = answerShape.safeParse(await response.json());
      if (!read.success) throw new DnsUnreadableError('The resolver gave no answer that can be read');
      const { Status: status, Answer: records } = read.data;
      if (status === noSuchName) return [];
      if (status !== answered)
        throw new DnsUnreadableError(`The DNS answered ${name} with the error ${status}`);
      return records.filter(({ type }) => type === kinds[kind]).map(({ data }) => data);
    } catch (error) {
      if (error instanceof DnsUnreadableError) throw error;
      throw new DnsUnreadableError(`The DNS of ${name} could not be read`, { cause: error });
    } finally {
      done.abort();
    }
  }
  return {
    texts: async (name) => (await ask(name, 'TXT')).map(joinText),
    mailServers: async (name) =>
      (await ask(name, 'MX'))
        .map((data) => {
          const [preference = '0', host = ''] = data.trim().split(/\s+/);
          return { preference: Number(preference), host: host.replace(/\.$/, '').toLowerCase() };
        })
        .sort((a, b) => a.preference - b.preference)
        // One lonely dot says that the name takes no mail (RFC 7505).
        .flatMap(({ host }) => (host === '' ? [] : [host])),
  };
}
