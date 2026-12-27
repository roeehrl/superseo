/** A stop reaches a phone, and the person leaves it until a day. Chapter 28 section 8, chapter 18b section 6.8. */
import { buildConnection } from '../../../packages/testing/src/builders/connections_browser.ts';
import { jobCall } from '../../../services/api/src/hub/index.ts';
import { codonic, endsWell, expect, minutes, people, test } from './support/index.ts';

test('a stop is on the phone at once, and leaving it stops the reminders and not the stop', async ({
  open,
  platform,
  problems,
}) => {
  problems.allow(/status of 501/);
  const { app, worker } = platform;
  const phone = await open(people.dana, { phone: true, at: '/notifications' });
  const title = phone.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Nothing has stopped.');
  await expect(phone.getByText(/^You have no notice\./)).toBeVisible();

  const connection = await buildConnection(app.build, {
    org_id: codonic.id,
    provider: 'bing_webmaster',
    kind: 'numbers',
    credential_kind: 'api_key',
    label: 'Bing Webmaster Tools',
    owner_id: people.dana.membershipId,
    connected_by: people.dana.membershipId,
    state: 'lost',
  });
  const { services } = worker.worker;
  await services.app.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, (trx) =>
    jobCall({ trx, jobKind: 'sweep.timers', orgId: codonic.id, ...services }).emit({
      name: 'connection.lost',
      record: { kind: 'connection', id: connection.id },
      state_before: 'healthy',
      state_after: 'lost',
    }),
  );
  await platform.settle();
  await platform.advance(minutes(1));
  // Nobody pressed anything: the stream told the page.
  await expect(title).toHaveText('One stop is live.');
  const stops = phone.getByTestId('stops');
  await expect(stops).toContainText('Bing Webmaster Tools');
  await expect(stops).toContainText('The repair is done on a computer.');

  await phone.getByRole('button', { name: 'Mark all read' }).click();
  await expect(phone.getByText('All read')).toBeVisible();
  await expect(title).toHaveText('One stop is live.');

  await stops.getByRole('button', { name: 'Leave it until' }).click();
  await stops.getByLabel('Leave it until').fill('2027-01-14');
  await stops.getByRole('button', { name: 'Leave it', exact: true }).click();
  await expect(stops).toContainText(/Left by Dana Reyes until .*14 Jan/);

  await endsWell(platform, {
    operations: ['notification.read_mark', 'notification.snooze'],
    events: ['connection.lost', 'notice.sent', 'notice.snoozed'],
    tasks: [],
    secrets: [],
  });
});
