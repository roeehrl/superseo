/**
 * A mailbox at Gmail that a test writes mails into, in the forms of `packages/connectors/test/gmail.recordings.ts`.
 * The real adapter reads it. A report is a mail with parts.
 */
const base = 'https://gmail.googleapis.com/gmail/v1/users/me';

interface Part {
  readonly mimeType: string;
  readonly text: string;
}
export interface FakeMail {
  readonly id: string;
  readonly threadId: string;
  readonly at: Date;
  readonly headers: Readonly<Record<string, string>>;
  readonly text: string;
  readonly labels: readonly string[];
  readonly parts?: readonly Part[];
  /** The point of the history at which it came. */
  readonly point: number;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const refusal = (code: number, reason: string) =>
  json(
    { error: { code, message: reason, errors: [{ message: reason, domain: 'usageLimits', reason }] } },
    code,
  );
const base64 = (text: string) => Buffer.from(text).toString('base64url');

export function createGmail(clock: { now(): Date }) {
  let made = 0;
  let point = 1000;
  const state = {
    address: 'nobody@studio.example',
    mails: [] as FakeMail[],
    /** Points before it are forgotten. */
    oldest: 0,
    pageSize: 500,
    /** What each request meets first. Null: it goes through. */
    trouble: null as null | ((path: string) => Response | Error | null),
    asked: [] as string[],
    watched: [] as unknown[],
    postmaster: null as null | ((domain: string, body: unknown) => Response),
  };

  /** A mail that came or that was sent, at this moment. */
  function put(
    given: Partial<Omit<FakeMail, 'point'>> & { from?: string; answers?: string; auto?: string },
  ): FakeMail {
    made += 1;
    point += 1;
    const { from = 'ada@press.example', answers, auto, ...mail } = given;
    const id = mail.id ?? `f${made.toString(16).padStart(6, '0')}`;
    const all: FakeMail = {
      id,
      threadId: id,
      at: clock.now(),
      text: 'Hello',
      labels: ['INBOX', 'UNREAD'],
      ...mail,
      headers: {
        From: from,
        To: state.address,
        Subject: 'Re: A note',
        'Message-ID': `<${id}@mail.example>`,
        ...(answers === undefined ? {} : { 'In-Reply-To': answers, References: answers }),
        ...(auto === undefined ? {} : { 'Auto-Submitted': auto }),
        ...mail.headers,
      },
      point,
    };
    state.mails.push(all);
    return all;
  }

  const listed = ({ id, threadId, labels }: FakeMail) => ({ id, threadId, labelIds: labels });
  const headersOf = ({ headers }: FakeMail, only?: readonly string[]) =>
    Object.entries(headers)
      .filter(([name]) => only === undefined || only.some((one) => one.toLowerCase() === name.toLowerCase()))
      .map(([name, value]) => ({ name, value }));
  const partOf = (mimeType: string, text: string, partId: string, headers: object[] = []) => ({
    partId,
    mimeType,
    filename: '',
    headers,
    body: { size: Buffer.byteLength(text), data: base64(text) },
  });
  const full = (mail: FakeMail) => ({
    ...listed(mail),
    internalDate: String(mail.at.getTime()),
    payload:
      mail.parts === undefined
        ? partOf('text/plain', mail.text, '', headersOf(mail))
        : {
            partId: '',
            mimeType: 'multipart/report',
            filename: '',
            headers: headersOf(mail),
            body: { size: 0 },
            parts: [
              partOf('text/plain', mail.text, '0'),
              ...mail.parts.map(({ mimeType, text }, index) => partOf(mimeType, text, String(index + 1))),
            ],
          },
  });

  const answer = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.host === 'gmailpostmastertools.googleapis.com') {
      if (state.postmaster === null) return refusal(403, 'forbidden');
      return state.postmaster(url.pathname.split('/')[3] ?? '', await request.json());
    }
    if (url.host === 'oauth2.googleapis.com') return json({ error: 'invalid_grant' }, 400);
    const path = url.href.slice(base.length).split('?')[0] ?? '';
    if (path === '/profile') {
      return json({
        emailAddress: state.address,
        messagesTotal: state.mails.length,
        threadsTotal: 1,
        historyId: String(point),
      });
    }
    if (path === '/settings/sendAs') {
      return json({ sendAs: [{ sendAsEmail: state.address, displayName: 'Dana', isPrimary: true }] });
    }
    if (path === '/watch') {
      state.watched.push(await request.json());
      return json({ historyId: String(point), expiration: String(clock.now().getTime() + 7 * 86_400_000) });
    }
    if (path === '/history') {
      const since = Number(url.searchParams.get('startHistoryId'));
      if (since < state.oldest) return refusal(404, 'notFound');
      const history = state.mails
        .filter((mail) => mail.point > since)
        .map((mail) => ({ id: String(mail.point), messagesAdded: [{ message: listed(mail) }] }));
      return json({ history, historyId: String(point) });
    }
    if (path === '/messages') {
      const after = Number(/after:(\d+)/.exec(url.searchParams.get('q') ?? '')?.[1]) * 1000;
      const from = Number(url.searchParams.get('pageToken') ?? 0);
      const all = state.mails.filter(({ at, labels }) => at.getTime() >= after && !labels.includes('SENT'));
      const page = all.slice(from, from + state.pageSize);
      const next = from + state.pageSize;
      return json({
        messages: page.map(listed),
        resultSizeEstimate: all.length,
        ...(next < all.length ? { nextPageToken: String(next) } : {}),
      });
    }
    const thread = /^\/threads\/(.+)$/.exec(path)?.[1];
    if (thread !== undefined) {
      const messages = state.mails.filter(({ threadId }) => threadId === thread);
      return messages.length === 0
        ? refusal(404, 'notFound')
        : json({ id: thread, messages: messages.map(listed) });
    }
    const mail = state.mails.find(({ id }) => path === `/messages/${id}`);
    if (mail === undefined) return refusal(404, 'notFound');
    if (url.searchParams.get('format') === 'metadata') {
      const headers = headersOf(mail, url.searchParams.getAll('metadataHeaders'));
      return json({ id: mail.id, threadId: mail.threadId, payload: { headers } });
    }
    return json(full(mail));
  };

  return {
    state,
    put,
    /** Takes one out, as a person who deletes it. */
    drop(id: string) {
      state.mails = state.mails.filter((mail) => mail.id !== id);
    },
    point: () => String(point),
    /** What was asked of Gmail since the last look, without the address. */
    asked: () => state.asked.splice(0),
    reset() {
      Object.assign(state, {
        mails: [],
        oldest: 0,
        pageSize: 500,
        trouble: null,
        asked: [],
        watched: [],
        postmaster: null,
      });
    },
    reach: (async (input, init) => {
      const request = new Request(input, init);
      const { host, pathname, search } = new URL(request.url);
      const path = pathname.replace('/gmail/v1/users/me', '');
      state.asked.push(`${path}${search.includes('format=full') ? ' in full' : ''}`);
      const trouble = host === 'oauth2.googleapis.com' ? null : (state.trouble?.(path) ?? null);
      if (trouble instanceof Error) throw trouble;
      return trouble ?? answer(request);
    }) as typeof fetch,
  };
}
export type FakeGmail = ReturnType<typeof createGmail>;
export { json, refusal };

/** A delivery report as RFC 3464 writes it. */
export const deliveryReport = (
  to: string,
  given: { status: string; action?: string; said?: string },
): Pick<FakeMail, 'text' | 'parts'> & { from: string; auto: string } => ({
  from: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
  auto: 'auto-replied',
  text: `Your message to ${to} could not be delivered.`,
  parts: [
    {
      mimeType: 'message/delivery-status',
      text: `Reporting-MTA: dns; googlemail.com\r\n\r\nFinal-Recipient: rfc822; ${to}\r\nAction: ${
        given.action ?? 'failed'
      }\r\nStatus: ${given.status}\r\nDiagnostic-Code: smtp; ${given.said ?? given.status}\r\n`,
    },
  ],
});
