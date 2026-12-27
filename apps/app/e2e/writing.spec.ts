/**
 * Writing and talking: a person changes a draft and checks their own words for a brief, answers a reply with their
 * own yes, and confirms in a chat what an agent proposed. Chapter 18a sections 8.4 to 8.6 and 8.8.
 */
import aBrief from './shots/Brief.ts';
import { someChats } from './shots/Chats.ts';
import aDraft from './shots/Draft.ts';
import { anInbox } from './shots/Inbox.ts';
import { codonic, endsWell, expect, type Platform, people, test } from './support/index.ts';

const draftOf = async ({ app }: Platform, kind: 'brief' | 'text') => {
  const rows = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('drafts').selectAll().where('org_id', '=', codonic.id).execute(),
  );
  const found = rows.find((row) => (row.kind === 'brief') === (kind === 'brief'));
  if (found === undefined) throw new Error(`The sample has no ${kind}`);
  return found;
};

test('a person saves a version of a draft, and checks their own words for a brief', async ({
  open,
  platform,
}) => {
  await aDraft(platform);
  await aBrief(platform);
  const draft = await draftOf(platform, 'text');
  const page = await open(people.dana, { at: `/drafts/${draft.id}` });
  await page.getByTestId('edit').click();
  const words = page.getByTestId('field-body');
  await words.fill('A door tag belongs on the plan, and we check it on every sheet.');
  await page.getByTestId('save').click();
  await expect(page.getByTestId('text')).toContainText('we check it on every sheet');
  await expect(page.getByTestId('version-4')).toBeVisible();
  const saved = await platform.app.find('drafts', draft.id);
  expect(saved?.title).toBe(draft.title);

  const brief = await draftOf(platform, 'brief');
  await page.goto(`/briefs/${brief.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hacker News is yours to write');
  await expect(page.getByTestId('gate-1')).toContainText('The demo is recorded.');
  await page.getByTestId('your-title').fill('Show HN: hopsesh moves a coding session to another machine');
  await page.getByTestId('your-words').fill('I made a tool that continues a session on another machine.');
  await page.getByTestId('check-text').click();
  await expect(page.getByTestId('check-answer')).toBeVisible();

  await endsWell(platform, {
    operations: ['draft.save_version'],
    events: ['draft.version_saved'],
    tasks: [],
    secrets: [],
  });
});

test('a person answers a reply with their own yes, and confirms in a chat what an agent proposed', async ({
  open,
  platform,
}) => {
  const { marit, sofia } = await anInbox(platform);
  const chats = await someChats(platform, 'pad', 'Pad');
  const page = await open(people.dana, { at: '/inbox' });
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('3 replies wait for you.');
  await page.getByTestId(`thread-${marit.thread.id}`).getByRole('link').first().click();
  await expect(page.getByTestId('open-thread')).toContainText('Could you show it on one of our own sets?');

  // Nothing is given before the yes, and the dialog shows the text that it holds for.
  await page.getByTestId('approve-and-send').click();
  await expect(page.getByTestId('fingerprint')).toBeVisible();
  const [waiting] = await platform.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('approvals')
      .selectAll()
      .where('record_id', '=', marit.thread.id)
      .where('org_id', '=', codonic.id)
      .execute(),
  );
  expect(waiting?.state).toBe('pending');
  await page.getByTestId('give-yes').click();
  await expect(page.getByTestId('given')).toBeVisible();
  expect((await platform.app.find('approvals', waiting?.id ?? ''))?.decided_by).toBe(
    people.dana.membershipId,
  );

  // Somebody who is not interested: the thread closes, and the lead with it.
  await page.goto(`/inbox/${sofia.thread.id}`);
  await page.getByTestId('not-interested').click();
  await expect(page.getByText('The thread is closed, and the lead with it.')).toBeVisible();
  expect((await platform.app.find('mail_threads', sofia.thread.id))?.state).toBe('closed');

  await page.goto(`/chats/${chats.thread.id}`);
  await expect(page.getByTestId('open-thread')).toContainText('Is the price per seat public?');
  await expect(page.getByTestId(`run-${chats.run.id}`)).toContainText('fact.propose');
  await page.getByTestId(`confirm-${chats.fact.id}`).click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId(`changed-${chats.fact.id}`)).toContainText('It is on the fact sheet.');
  await page.getByTestId('share').click();
  await expect(page.getByTestId('unshare')).toBeVisible();
  await page.getByTestId('add-note').click();
  await page.getByTestId('note-text').fill('Never name a number for a seat.');
  await page.getByTestId('save-note').click();
  await expect(page.getByTestId('notes')).toContainText('Never name a number for a seat.');

  await page.goto(`/chats/${chats.week.id}`);
  await page.getByTestId('delete').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page).toHaveURL(/\/chats$/);
  expect(await platform.app.find('chat_threads', chats.week.id)).toBeFalsy();

  await endsWell(platform, {
    operations: [
      'thread.reply_send',
      'approval.give',
      'thread.kind_set',
      'thread.close',
      'fact.confirm',
      'chat.thread_share',
      'agent.note_save',
      'chat.thread_delete',
    ],
    events: ['approval.requested', 'approval.approved', 'thread.closed'],
    tasks: [],
    secrets: [],
  });
});
