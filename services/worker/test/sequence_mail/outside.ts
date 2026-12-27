/** Gmail as `mailbox_reading/gmail.ts` keeps it, which also takes what is sent, and the DNS as a resolver tells it. */
import { createGmail, type FakeMail, json, refusal } from '../mailbox_reading/gmail.ts';

export interface SentHere {
  readonly id: string;
  readonly threadId: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly headers: Readonly<Record<string, string>>;
}

const readRaw = (raw: string) => {
  const [head = '', ...body] = Buffer.from(raw, 'base64url').toString().split('\r\n\r\n');
  const lines = head.replaceAll(/\r\n[ \t]/g, ' ').split('\r\n');
  return {
    headers: Object.fromEntries(
      lines.map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)] as const),
    ),
    text: body.join('\r\n\r\n'),
  };
};

export function createSendingGmail(clock: { now(): Date }) {
  const gmail = createGmail(clock);
  const sending = {
    sent: [] as SentHere[],
    /** What becomes of the next send. `cut`: Gmail takes it, and the answer is lost. Null: it is taken. */
    trouble: null as null | 'cut' | (() => Response | Error),
    /** The headers that a mail of the mailbox to itself arrives with. */
    arrivesWith: {} as Record<string, string>,
  };
  const listed = ({ id, threadId }: FakeMail) => ({ id, threadId });

  async function take(request: Request): Promise<Response> {
    const { raw, threadId } = (await request.json()) as { raw: string; threadId?: string };
    const { trouble } = sending;
    if (typeof trouble === 'function') {
      const answer = trouble();
      if (answer instanceof Error) throw answer;
      return answer;
    }
    const { headers, text } = readRaw(raw);
    const isOwn = headers.To?.includes(gmail.state.address) === true;
    const mail = gmail.put({
      ...(threadId === undefined ? {} : { threadId }),
      headers: { ...headers, ...(isOwn ? sending.arrivesWith : {}) },
      text,
      labels: ['SENT'],
    });
    sending.sent.push({
      id: mail.id,
      threadId: mail.threadId,
      to: headers.To ?? '',
      subject: headers.Subject ?? '',
      text,
      headers,
    });
    if (trouble === 'cut') {
      sending.trouble = null;
      throw new TypeError('fetch failed');
    }
    return json({ id: mail.id, threadId: mail.threadId });
  }

  return {
    ...gmail,
    sending,
    reset() {
      gmail.reset();
      Object.assign(sending, { sent: [], trouble: null, arrivesWith: {} });
    },
    reach: (async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname.endsWith('/messages/send')) return take(request);
      const isSearch = url.pathname.endsWith('/messages') && url.searchParams.get('q')?.includes('in:sent');
      if (isSearch === true) {
        const trouble = gmail.state.trouble?.('/messages') ?? null;
        if (trouble !== null) {
          if (trouble instanceof Error) throw trouble;
          return trouble;
        }
        const since = Number(/after:(\d+)/.exec(url.searchParams.get('q') ?? '')?.[1] ?? 0) * 1000;
        const messages = gmail.state.mails
          .filter(({ labels, at }) => labels.includes('SENT') && at.getTime() >= since)
          .map(listed);
        return json({ messages, resultSizeEstimate: messages.length });
      }
      return gmail.reach(request);
    }) as typeof fetch,
  };
}
export type SendingGmail = ReturnType<typeof createSendingGmail>;
export { refusal };

const numbers = { TXT: 16, MX: 15 } as const;

/** Records by "KIND name", as https://dns.google/resolve answers them. */
export function createDns() {
  const state = {
    records: new Map<string, readonly string[]>(),
    /** What the resolver does in place of an answer. */
    trouble: null as null | (() => Response | Error),
    asked: [] as string[],
  };
  return {
    state,
    set: (kind: keyof typeof numbers, name: string, ...data: string[]) =>
      state.records.set(`${kind} ${name}`, data),
    reach: (async (input) => {
      const url = new URL(String(input));
      if (url.origin !== 'https://dns.google') throw new Error(`Nobody expected ${url.href}`);
      const kind = url.searchParams.get('type') as keyof typeof numbers;
      const name = url.searchParams.get('name') ?? '';
      state.asked.push(`${kind} ${name}`);
      const trouble = state.trouble?.() ?? null;
      if (trouble instanceof Error) throw trouble;
      if (trouble !== null) return trouble;
      const data = state.records.get(`${kind} ${name}`);
      if (data === undefined)
        return json({ Status: 3, TC: false, Question: [{ name, type: numbers[kind] }] });
      return json({
        Status: 0,
        Answer: data.map((one) => ({ name, type: numbers[kind], TTL: 300, data: one })),
      });
    }) as typeof fetch,
  };
}
export type FakeDns = ReturnType<typeof createDns>;
