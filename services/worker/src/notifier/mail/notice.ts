/** The two emails of a notice: EmailStop and EmailNeedsYou, 18b sections 3.7 and 3.8, and the line of a push. */
import type { Trx } from '@superseo/db';
import type { Step } from '../deliveries.ts';
import { pageUrl } from '../links.ts';
import { backupPerson, listPeople, type Person, type Rule, type Settings } from '../people.ts';
import { find, type NoticeRow, oneLine } from '../rows.ts';
import { streamsOf } from '../streams.ts';
import type { Page, Thing } from '../things.ts';
import { hour } from '../timing.ts';
import { noticeWords, type Words, wordsFor } from '../words/index.ts';
import type { Letter, Line, Link, Part, Section } from './letter.ts';
import { sectionsOf } from './sections.ts';

export interface Item {
  readonly notice: NoticeRow;
  readonly rule: Rule;
  readonly thing: Thing;
  readonly step: Step;
}

export interface Writing {
  readonly trx: Trx;
  readonly now: Date;
  readonly appOrigin: string;
  readonly person: Person;
  readonly settings: Settings;
}

/** Needs at least one item, and all of one organization and one urgency. */
export async function noticeLetter(writing: Writing, items: readonly Item[]): Promise<Letter> {
  const [item] = items;
  if (item === undefined) throw new Error('A letter about nothing');
  const words = wordsFor(writing.settings);
  return items.length === 1 ? about(writing, words, item) : list(writing, words, items);
}

type Shape = Pick<
  Letter,
  'subject' | 'top' | 'about' | 'title' | 'lead' | 'sections' | 'button' | 'links' | 'footer'
>;

function letter(writing: Writing, words: Words, urgency: string, shape: Shape): Letter {
  const { settings } = writing;
  return {
    ...shape,
    locale: settings.locale,
    chip: words(urgency === 'stop' ? 'mail.chip.stop' : 'mail.chip.needs_you'),
    chipKind: urgency === 'stop' ? 'stop' : 'needs_you',
    promise: words('mail.nothing_here'),
    footer: [
      ...shape.footer.filter((line) => line !== ''),
      ...(urgency === 'stop' ? [words('mail.last_channel')] : []),
    ],
    settings: link(writing, words('mail.settings'), { name: 'Notifications', params: {} }),
    subject: oneLine(shape.subject, 200),
  };
}

const link = ({ appOrigin }: Pick<Writing, 'appOrigin'>, label: string, page: Page): Link => ({
  label,
  url: pageUrl(appOrigin, page),
});

async function about(writing: Writing, words: Words, item: Item): Promise<Letter> {
  const { trx } = writing;
  const { notice, thing } = item;
  const say = (part: 'subject' | 'line' | 'why' | 'if_nobody_acts' | 'action') =>
    noticeWords(words, notice.event, part, thing.values);
  const own = await sectionsOf(trx, words, notice, writing.appOrigin);
  const text = (value: string): Part => ({ kind: 'text', text: value });
  const isStop = notice.urgency === 'stop';
  const also = isStop ? null : await proposedWith(trx, notice);

  const sections: Section[] = isStop
    ? [
        ...own,
        await stillRuns(writing, words, notice),
        { heading: words('mail.block.nobody'), parts: [text(say('if_nobody_acts'))] },
        { heading: words('mail.block.one_thing'), parts: [text(say('action'))] },
      ]
    : [
        ...own,
        ...(also === null
          ? []
          : [{ heading: words('mail.block.also'), parts: [text(words('mail.also.text'))] }]),
        { heading: words('mail.block.do_nothing'), parts: [text(say('if_nobody_acts'))] },
        { heading: words('mail.block.one_thing'), parts: [text(say('action'))] },
      ];

  const { product, place } = thing.values;
  return letter(writing, words, notice.urgency, {
    subject: say('subject'),
    top: await topLine(writing, words, item),
    about: [product, place].filter((name) => typeof name === 'string').join(' · ') || null,
    title: say('line'),
    lead: [say('why')],
    sections,
    button: link(writing, words('mail.open'), thing.page),
    links: [
      ...(also === null
        ? []
        : [
            link(writing, words('mail.standing'), {
              name: 'StandingApprovalDetail',
              params: { standing: also, approval: notice.record_id },
            }),
          ]),
      link(writing, words('mail.leave'), { name: 'Notifications', params: { notice: notice.id } }),
    ],
    footer: [await repeats(writing, words, item), await because(writing, words, item)],
  });
}

/** What one turn of a supervisor asked, in one email that lists each item. Chapter 05 section 6.4. */
async function list(writing: Writing, words: Words, items: readonly Item[]): Promise<Letter> {
  const [first] = items as readonly [Item, ...Item[]];
  const isStop = first.notice.urgency === 'stop';
  const form = isStop ? 'stop' : 'needs_you';
  const ends = items.flatMap(({ thing }) => (thing.ends_at === null ? [] : [thing.ends_at.getTime()]));
  const values = {
    organization: first.thing.values.organization,
    count: items.length,
    ends_at: ends.length === 0 ? null : new Date(Math.min(...ends)),
  };
  const rows: Line[] = items.map(({ notice, thing }) => ({
    title: noticeWords(words, notice.event, 'line', thing.values),
    detail: noticeWords(words, notice.event, 'if_nobody_acts', thing.values),
    ...(thing.ends_at === null ? {} : { side: words('mail.by', { ends_at: thing.ends_at }) }),
    url: pageUrl(writing.appOrigin, thing.page),
  }));
  return letter(writing, words, first.notice.urgency, {
    subject: words(`mail.many.subject.${form}`, values),
    top: await topLine(writing, words, first),
    about: null,
    title: words(`mail.many.title.${form}`, values),
    lead: [words('mail.many.why')],
    sections: [
      { heading: words(isStop ? 'mail.chip.stop' : 'digest.needs_you'), parts: [{ kind: 'rows', rows }] },
      ...(isStop ? [await stillRuns(writing, words, first.notice)] : []),
    ],
    button: link(writing, words('digest.open'), { name: 'Main', params: {} }),
    links: [],
    footer: [await repeats(writing, words, first), await because(writing, words, first)],
  });
}

/** A nudge says how long it has waited, and a copy that was passed on says who was told first. */
async function topLine(
  writing: Writing,
  words: Words,
  { notice, thing, step }: Item,
): Promise<string | null> {
  if (step === 'first') return null;
  const { now, trx } = writing;
  if (notice.urgency !== 'stop') {
    const { ends_at } = thing;
    if (ends_at === null) return words('mail.top.waits');
    return words(thing.values.decided === 'yes' ? 'mail.top.decided' : 'mail.top.expires', { ends_at });
  }
  const hours = Math.floor((now.getTime() - notice.created_at.getTime()) / hour);
  const then = step === 'escalation' ? await toldFirst(trx, words, notice) : '';
  const said =
    hours < 48
      ? words('mail.top.still', { hours, then })
      : words('mail.top.still_days', { days: Math.floor(hours / 24), then });
  return said.trim();
}

async function toldFirst(trx: Trx, words: Words, notice: NoticeRow): Promise<string> {
  const rows = await trx
    .selectFrom('notification_deliveries')
    .select('membership_id')
    .distinct()
    .where('notification_id', '=', notice.id)
    .where('step', '=', 'first')
    .execute();
  const ids = new Set(rows.map(({ membership_id }) => membership_id));
  const names = (await listPeople(trx))
    .filter(({ membership_id }) => ids.has(membership_id))
    .map((person) => oneLine(person.name || person.email));
  if (names.length === 0) return '';
  return words('mail.top.told_first', {
    people: names.join(', '),
    count: names.length,
    since: notice.created_at,
  });
}

async function stillRuns(writing: Writing, words: Words, notice: NoticeRow): Promise<Section> {
  const { trx, now } = writing;
  const organization = await find(trx, 'organizations', notice.org_id);
  const heading = words('mail.block.runs');
  if (organization === undefined) return { heading, parts: [] };
  if (notice.event === 'pause.started') {
    return { heading, parts: [{ kind: 'text', text: words('mail.runs.reading') }] };
  }
  const products = await trx
    .selectFrom('products')
    .select(['name', 'streams'])
    .where('state', '<>', 'archived')
    .where('paused', '=', false)
    .orderBy('name')
    .execute();
  const names = products.flatMap(({ name, streams }) =>
    streamsOf(streams)
      .filter((stream) => !stream.stopped && stream.until !== null && stream.until > now)
      .map((stream) => (stream.name === null ? name : `${name}: ${stream.name}`)),
  );
  const until = organization.runs_alone_until;
  const values = { organization: organization.name, until };
  const text =
    until !== null && until > now ? words('mail.runs.until', values) : words('mail.runs.rest', values);
  return {
    heading,
    parts: [
      { kind: 'text', text },
      ...(names.length === 0
        ? []
        : [{ kind: 'rows', rows: [...new Set(names)].map((title) => ({ title: oneLine(title) })) } as const]),
    ],
  };
}

async function repeats(writing: Writing, words: Words, { notice, rule }: Item): Promise<string> {
  const { trx } = writing;
  if (notice.urgency !== 'stop') {
    const at = notice.next_nudge_at;
    return at === null || at <= writing.now ? '' : words('mail.repeat.once', { at });
  }
  const organization = (await find(trx, 'organizations', notice.org_id))?.name;
  const said = [words(notice.event === 'handoff.opened' ? 'mail.repeat.handoff' : 'mail.repeat.stop')];
  if (rule.backup_after_minutes !== null && notice.told_owners_at === null) {
    const backup = await backupPerson(trx, notice.org_id);
    if (backup !== null && notice.told_backup_at === null) {
      const person = oneLine(backup.name || backup.email);
      said.push(words('mail.next.backup', { person, organization }));
    } else said.push(words('mail.next.owners', { organization }));
  }
  return said.join(' ');
}

async function because(writing: Writing, words: Words, item: Item): Promise<string> {
  const { person, trx } = writing;
  const { notice, thing, step } = item;
  const values = { organization: thing.values.organization };
  const why = async () => {
    if (thing.owner === person.membership_id) return words('mail.because.owner', values);
    const backup = notice.told_backup_at === null ? null : await backupPerson(trx, notice.org_id);
    if (backup?.membership_id === person.membership_id) return words('mail.because.backup', values);
    if (step === 'escalation' || item.rule.reaches === 'record_owner_and_owners') {
      return words('mail.because.org_owner', values);
    }
    return words('mail.because.approver', values);
  };
  return words('mail.sent_to', { email: person.email, why: await why() });
}

/** A standing approval that was proposed for items like this one. Its yes is asked on its own page. */
async function proposedWith(trx: Trx, notice: NoticeRow): Promise<string | null> {
  if (notice.event !== 'approval.requested') return null;
  const row = await find(trx, 'approvals', notice.record_id);
  if (row === undefined || row.standing_kind === null || row.product_id === null) return null;
  const found = await trx
    .selectFrom('standing_approvals')
    .select('id')
    .where('state', '=', 'proposed')
    .where('product_id', '=', row.product_id)
    .where('kind', '=', row.standing_kind)
    .where('venue_id', 'is not distinct from', row.venue_id)
    .where('account_id', 'is not distinct from', row.account_id)
    .where('mailbox_id', 'is not distinct from', row.mailbox_id)
    .orderBy('created_at', 'desc')
    .executeTakeFirst();
  return found?.id ?? null;
}

/** The title and the one line of a push. */
export function pushLine(words: Words, items: readonly Item[]): { title: string; body: string } {
  const [first] = items;
  if (first === undefined) throw new Error('A push about nothing');
  const { notice, thing, step } = first;
  const form = notice.urgency === 'stop' ? 'stop' : 'needs_you';
  const title = words(`push.title.${form}`, thing.values);
  if (items.length > 1) return { title, body: words(`push.many.${form}`, { count: items.length }) };
  const body =
    form === 'stop' && step !== 'first'
      ? words('push.still', { line: noticeWords(words, notice.event, 'line', thing.values) })
      : noticeWords(words, notice.event, 'subject', thing.values);
  return { title: oneLine(title), body: oneLine(body, 178) };
}
