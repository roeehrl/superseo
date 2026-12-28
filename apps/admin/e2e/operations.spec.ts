/** The platform's owner looks after the queues, stops one organization's agents, and answers a flag. 18b sections 5.1 and 5.3. */
import { sampleIds } from '../../../packages/testing/src/world/sample/index.ts';
import { codonic, endsWell, expect, staff, test, tidewater } from './support/index.ts';

test.use({ platformOptions: { sample: true } });

test('a failed job is looked at and run again, and the agents of one organization stop and go on', async ({
  open,
  platform,
}) => {
  // Support reads all of it and changes nothing.
  const support = await open(staff.support, { at: '/operations' });
  await expect(support.getByTestId('open-kill.outbound')).toBeDisabled();
  await support.close();

  const page = await open(staff.owner, { at: '/operations' });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('One stop notice reached nobody.');
  const unreached = page.getByTestId('reached-nobody');
  await expect(unreached).toContainText(tidewater.name);
  await unreached.getByRole('button', { name: 'Mark as looked at' }).click();
  await page.getByTestId('notice-note').fill('Called its owner');
  await page.getByTestId('notice-act').click();
  await expect(unreached).toContainText('Called its owner');

  const failed = page.getByTestId('jobs').getByRole('row').filter({ hasText: 'collect.bing_webmaster' });
  await failed.getByRole('button', { name: /^Open collect\.bing_webmaster/ }).click();
  await expect(page.getByTestId('job-error')).toContainText('Bing answered 401');
  await page.getByTestId('ack-note').fill('The key was replaced');
  await page.getByTestId('ack-act').click();
  await expect(page.getByTestId('looked-at')).toContainText('The key was replaced');
  await page.getByTestId('retry').click();
  await expect(page.getByTestId('retried')).toBeVisible();
  await page.keyboard.press('Escape');

  // The organization is chosen by its name, and the switch asks before it does anything.
  await page.getByTestId('open-agents').click();
  await page.getByTestId('agents-organization').getByRole('combobox').selectOption({ label: codonic.name });
  await page.getByTestId('reason-agents-new').fill('A run writes too much');
  await page.getByTestId('set-agents-new').click();
  await expect(page.getByTestId('confirm')).toContainText(`For ${codonic.name}`);
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('switched')).toContainText('It is stopped.');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'The agents of one organization are stopped.',
  );
  await expect(page.getByTestId('board')).toContainText('Agents of 1 organization stopped');

  const place = `kill.org_agents-${codonic.id}`;
  await page.getByTestId(`open-${place}`).click();
  await page.getByTestId(`reason-agents-${codonic.id}`).fill('It was one draft');
  await page.getByTestId(`set-agents-${codonic.id}`).click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('switched')).toContainText('It goes on.');

  await page.getByTestId('change-retention.purge').click();
  await page.getByTestId('schedule-cron').fill('10 3 * * *');
  await page.getByTestId('schedule-save').click();
  await expect(page.getByTestId('schedule-next')).toContainText('03:10');

  await endsWell(platform, {
    operations: ['job.ack', 'job.retry', 'kill.org_agents'],
    events: ['pause.started', 'pause.ended'],
    tasks: [],
    secrets: [],
  });
  await endsWell(platform, {
    operations: ['job.ack'],
    events: [],
    tasks: [],
    secrets: [],
    orgId: tidewater.id,
  });
  await endsWell(platform, {
    operations: ['job.schedule_set'],
    events: [],
    tasks: [],
    secrets: [],
    orgId: null,
  });
});

test('one mailbox is stopped from its flag, the flag is closed, and the organization reads both', async ({
  open,
  platform,
}) => {
  const flag = sampleIds.abuseFlags.bounces;
  const mailbox = sampleIds.mailboxes.omar_reach;
  const page = await open(staff.owner, { at: `/abuse?flag=${flag}` });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `One flag is open: hard bounces at ${codonic.name}.`,
  );
  await expect(page.getByTestId(`flag-${flag}`)).toContainText('Waiting emails: 7, in sequences: 1');

  await page.getByTestId(`flag-stop-${flag}`).click();
  await page.getByTestId('mailbox-reason').fill('Two addresses did not exist');
  await page.getByTestId('mailbox-act').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('flag-told')).toContainText('is stopped');

  await page.getByTestId(`stop-${mailbox}`).click();
  await expect(page.getByTestId('also-paused')).toBeVisible();
  await page.getByTestId('mailbox-reason').fill('The list was cleaned');
  await page.getByTestId('mailbox-act').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('mailbox-told')).toContainText('is lifted');
  // What the mailbox did by itself stays for the organization to undo.
  await expect(page.getByTestId('mailboxes')).toContainText('Paused itself');

  await page.getByTestId(`flag-note-${flag}`).fill('The list was old');
  await page.getByTestId(`flag-close-${flag}`).click();
  await expect(page.getByTestId('flag-told')).toContainText('The flag is closed');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No flag is open.');
  await expect(page.getByTestId('closed-flags')).toContainText('The list was old');

  await page.getByTestId('reason-abuse.sending_suspend').fill('To be sure');
  await page.getByTestId('set-abuse.sending_suspend').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('sending-told')).toContainText('Its sending is stopped.');
  await expect(page.getByTestId(`org-${codonic.id}`)).toContainText('Sending stopped');

  await endsWell(platform, {
    operations: [
      'abuse.mailbox_suspend',
      'abuse.mailbox_resume',
      'abuse.flag_resolve',
      'abuse.sending_suspend',
    ],
    events: ['pause.started'],
    tasks: [],
    secrets: [],
  });
});
