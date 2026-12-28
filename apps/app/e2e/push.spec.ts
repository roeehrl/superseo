/** A browser takes a push through the worker of the app, `public/sw.js`. Chapter 05 section 6. */
import { endsWell, expect, origins, people, test } from './support/index.ts';

// The small Chromium that the other tests use refuses every notice, whatever it is allowed.
test.use({ channel: 'chromium' });

test('a browser that is asked for push installs the worker, which shows what comes', async ({
  open,
  platform,
  problems,
}) => {
  // Every browser of a test is a private one, and Chromium says on its console why such a one has no address.
  problems.allow(/does not support the Push API in incognito mode/);
  const page = await open(people.dana, { phone: true, at: '/notifications' });
  await page.context().grantPermissions(['notifications'], { origin: origins.app });
  await page.reload();
  await page.getByTestId('allow-push').click();
  // It gives no address, and the page says so.
  await expect(page.getByTestId('push-failed')).toBeVisible();
  expect(platform.fakes.push.sent).toEqual([]);

  const scope = `${origins.app}/`;
  const devtools = await page.context().newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    devtools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const found = registrations.find(({ scopeURL }) => scopeURL === scope);
      if (found !== undefined) resolve(found.registrationId);
    });
  });
  await devtools.send('ServiceWorker.enable');
  await devtools.send('ServiceWorker.deliverPushMessage', {
    origin: origins.app,
    registrationId: await registered,
    data: JSON.stringify({
      title: 'Bing Webmaster Tools lost its access',
      body: 'No figures come in until it is connected again.',
      url: `${origins.app}/notifications`,
      tag: 'one-notice',
    }),
  });
  const shown = () =>
    page.evaluate(async () => {
      const worker = await navigator.serviceWorker.getRegistration('/');
      return (await worker?.getNotifications())?.map(({ title, body, tag }) => ({ title, body, tag }));
    });
  await expect.poll(shown).toEqual([
    {
      title: 'Bing Webmaster Tools lost its access',
      body: 'No figures come in until it is connected again.',
      tag: 'one-notice',
    },
  ]);

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
