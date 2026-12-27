/**
 * End-to-end NimerPay billing flows against `createFakeNimerPay` (D47, plan §7.7):
 * 1. Full lifecycle: ask, approve, same-tab checkout, return, webhook-driven activation, renewal, failed renewal
 *    and recovery, ordinary refund (plan remains active), cancel, resume, cancel again, and period end to Internal.
 * 2. Portal cancellation and withdrawal refund ending access at once.
 * 3. Hebrew `ביטול עסקה` link on `/sign-in` with `lang="he"` while the API is stopped.
 */
import type { Page } from '@playwright/test';
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import { createFakeNimerPay, type FakeNimerPay } from '../../../packages/testing/src/fakes/nimerpay.ts';
import {
  codonic,
  days,
  endsWell,
  expect,
  minutes,
  origins,
  type Platform,
  people,
  test,
} from './support/index.ts';

const noLimits = Object.fromEntries(planLimits.map(({ key }) => [key, null])) as Record<PlanLimitKey, null>;
const checkoutOrigin = 'https://sandbox.checkout.codonic.dev';
const cancelUrl = `${checkoutOrigin}/pay/cancel/superseo`;
const returnUrl = `${origins.app}/settings?section=billing`;
const manifest = {
  customers_are: 'organisations',
  return_urls: { sandbox: [`${origins.app}/settings`], live: [] },
  plans: {
    solo: {
      name: { en: 'Solo', he: 'סולו' },
      prices: [
        { seller: 'us-llc', USD: 19, tax: 'added', every: 'month' },
        { seller: 'il-dealer', ILS: 69, tax: 'included', every: 'month' },
      ],
      grants: [{ kind: 'plan', plan: 'solo' }],
    },
    studio: {
      name: { en: 'Studio', he: 'סטודיו' },
      prices: [
        { seller: 'us-llc', USD: 49, tax: 'added', every: 'month' },
        { seller: 'il-dealer', ILS: 179, tax: 'included', every: 'month' },
      ],
      grants: [{ kind: 'plan', plan: 'studio' }],
    },
  },
};

let currentPay: FakeNimerPay | null = null;
let deliverEvents = true;

test.use({
  platformOptions: {
    environment: { APP_ORIGIN: origins.app },
    outside: (input, init) => {
      if (currentPay === null) return Promise.resolve(Response.json({ error: 'not_found' }, { status: 404 }));
      return currentPay.fetch(input, init);
    },
  },
});

async function seedBilling(platform: Platform): Promise<FakeNimerPay> {
  const pay = createFakeNimerPay({ clock: platform.app.clock, manifest });
  currentPay = pay;
  deliverEvents = true;

  pay.eventsTo(async (body, headers) => {
    if (!deliverEvents) return 503;
    const response = await platform.app.main.http.inject({
      method: 'POST',
      url: '/hooks/nimerpay',
      headers,
      payload: Buffer.from(body),
    });
    return response.statusCode;
  });

  const { rows } = await platform.app.database
    .pool('superseo_owner')
    .query("select id from provider_apps where provider = 'nimerpay' and host = ''");
  const connectorId = rows[0]?.id as string;
  await platform.app.staff.owner.ok('connector.key_set', {
    connector_id: connectorId,
    credential: {
      api_key: pay.credential.api_key as string,
      webhook_secret: pay.credential.webhook_secret as string,
    },
  });
  await platform.settle();

  // Save plans (after key_set so queued billing.catalogue succeeds on the first try).
  for (const [plan, peopleLimit] of [
    ['solo', 5],
    ['studio', 25],
  ] as const) {
    await platform.app.staff.admin.ok('plan.save', {
      key: plan,
      name: plan === 'solo' ? 'Solo' : 'Studio',
      limits: { ...noLimits, people: peopleLimit } as never,
      is_offered: true,
    });
  }
  await platform.settle();
  return pay;
}

async function routeCheckoutPage(
  page: Page,
  pay: FakeNimerPay,
  options: { readonly onPay?: (url: string) => Promise<void>; readonly returnTo?: string } = {},
) {
  await page.route(`${checkoutOrigin}/**`, async (route) => {
    const url = route.request().url();
    const sessionId = new URL(url).pathname.split('/').pop() ?? 'cs_unknown';
    const back = `${options.returnTo ?? returnUrl}&session_id=${encodeURIComponent(sessionId)}`;
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html><body>
        <h1>Fake NimerPay Checkout</h1>
        <button id="pay-now" type="button">Pay</button>
        <button id="decline-now" type="button">Decline</button>
        <script>
          document.getElementById('pay-now').addEventListener('click', () => {
            window.location.assign(${JSON.stringify(back)});
          });
          document.getElementById('decline-now').addEventListener('click', () => {
            window.location.assign(${JSON.stringify(back)});
          });
        </script>
      </body></html>`,
    });
    if (options.onPay !== undefined) await options.onPay(url);
    else {
      // Keep payment completion under test control via route interception only when requested.
      void pay;
    }
  });
}

async function advanceAndKeepSession(platform: Platform, ms: number) {
  const after = new Date(platform.app.clock.now().getTime() + ms);
  await platform.app.database
    .pool('superseo_owner')
    .query('update sessions set signed_in_at = $1, last_used_at = $1, expires_at = $2', [
      after,
      new Date(after.getTime() + days(30)),
    ]);
  await platform.advance(ms, ms);
}

async function approveLatest(page: Page, platform: Platform, expectedName?: string) {
  let approvalId = '';
  await expect
    .poll(async () => {
      const { rows } = await platform.app.database
        .pool('superseo_owner')
        .query(
          `select id from approvals where org_id = $1 and state = 'pending' order by created_at desc limit 1`,
          [codonic.id],
        );
      approvalId = (rows[0]?.id as string | undefined) ?? '';
      return approvalId;
    })
    .not.toBe('');
  await page.goto(`/approvals/${approvalId}`);
  if (expectedName !== undefined) {
    await expect(page.getByRole('heading', { level: 1 })).toContainText(expectedName);
  }
  await page.getByTestId('approve').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('ended')).toBeVisible();
  await platform.settle();
}

test('full checkout, renewal, failed renewal, refund, cancel, resume, and end lifecycle', async ({
  open,
  platform,
  problems,
}) => {
  const pay = await seedBilling(platform);
  const page = await open(people.dana, { at: '/settings?section=billing' });
  problems.allow(/inline/); // Inline script inside the mocked external checkout HTML page.

  let checkoutUrl = '';
  // Hold webhook delivery right after returning so we verify the page claims nothing before the event lands.
  await page.route(`${checkoutOrigin}/**`, async (route) => {
    checkoutUrl = route.request().url();
    const sessionId = new URL(checkoutUrl).pathname.split('/').pop() ?? 'cs_1';
    const back = `${returnUrl}&session_id=${encodeURIComponent(sessionId)}`;
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html><body>
        <h1>Fake NimerPay Checkout</h1>
        <a id="pay-return" href="${back}">Pay and return</a>
      </body></html>`,
    });
  });

  await expect(page.getByTestId('billing-ask-solo')).toBeVisible();
  await page.getByTestId('billing-ask-solo').click();
  await expect(page.getByTestId('billing-plan-solo').getByTestId('waits')).toBeVisible();

  await approveLatest(page, platform);
  await expect(page.getByTestId('pay-in-settings')).toBeVisible();
  await page.getByTestId('pay-in-settings').click();

  await expect(page.getByTestId('billing-to-pay')).toBeVisible();
  await page.getByTestId('billing-go-to-payment').click();
  // Same-tab navigation to NimerPay checkout page.
  await expect(page.getByRole('heading', { name: 'Fake NimerPay Checkout' })).toBeVisible();
  expect(checkoutUrl).toContain(`${checkoutOrigin}/pay/cs_`);

  // Return BEFORE NimerPay confirms: Settings still shows waiting hint and not Active.
  await page.getByRole('link', { name: 'Pay and return' }).click();
  await expect(page.getByTestId('billing-to-pay')).toBeVisible();
  await expect(
    page.getByText('Did you pay? It shows here as soon as the payment is confirmed, mostly within a minute.'),
  ).toBeVisible();

  // Now NimerPay completes checkout and sends signed events -> live `billing.*` stream updates Settings.
  const { payment_id: firstPaymentId } = await pay.completeCheckout(checkoutUrl, { country: 'US' });
  await platform.settle();
  await expect(page.getByTestId('billing-card')).toContainText('Active');
  await expect(page.getByTestId('billing-card')).toContainText('Solo');
  await expect(page.getByTestId('billing-test-note')).toBeVisible();
  // Verify the initial plan change event before advancing 90 days (when retention.purge trims old events).
  expect((await platform.app.events(codonic.id)).some((e) => e.name === 'billing.plan_change')).toBe(true);

  // Advance to renewal in one step so we do not run 1,500 half-hour scheduler ticks.
  await advanceAndKeepSession(platform, days(31));
  await pay.renew(codonic.id);
  await platform.settle();
  await expect(page.getByTestId('billing-card')).toContainText('Active');

  // Failed renewal -> past_due warning with Save another card button.
  await advanceAndKeepSession(platform, days(31));
  await pay.failRenewal(codonic.id);
  await platform.settle();
  await expect(page.getByTestId('billing-unpaid')).toBeVisible();
  await expect(page.getByTestId('billing-save-card')).toBeVisible();

  // Recover renewal.
  await pay.renew(codonic.id);
  await platform.settle();
  await expect(page.getByTestId('billing-unpaid')).toHaveCount(0);
  await expect(page.getByTestId('billing-card')).toContainText('Active');

  // Ordinary refund leaves the plan active.
  expect(firstPaymentId).toBeTruthy();
  await pay.refund(firstPaymentId as string);
  await platform.settle();
  await expect(page.getByTestId('billing-card')).toContainText('Active');
  await expect(page.getByTestId('billing-card')).toContainText('Solo');

  // Cancel with approval.
  await page.getByTestId('billing-cancel').click();
  await approveLatest(page, platform);
  await page.goto('/settings?section=billing');
  await expect(page.getByTestId('billing-keep')).toBeVisible();

  // Resume ("Keep it") with approval.
  await page.getByTestId('billing-keep').click();
  await approveLatest(page, platform);
  await page.goto('/settings?section=billing');
  await expect(page.getByTestId('billing-keep')).toHaveCount(0);
  await expect(page.getByTestId('billing-card')).toContainText('Active');

  // Cancel again and advance to period end -> back on Internal.
  await page.getByTestId('billing-cancel').click();
  await approveLatest(page, platform);
  const { rows: orgRows } = await platform.app.database
    .pool('superseo_owner')
    .query('select billing_state from organizations where id = $1', [codonic.id]);
  const accessUntil = new Date((orgRows[0].billing_state as { access_until: string }).access_until);
  const toEnd = Math.max(minutes(1), accessUntil.getTime() - platform.app.clock.now().getTime());
  await advanceAndKeepSession(platform, toEnd);
  await pay.endPeriod(codonic.id);
  await advanceAndKeepSession(platform, minutes(15));
  await platform.settle();

  await page.goto('/settings?section=billing');
  await expect(page.getByTestId('billing-card')).toContainText('Internal');
  await expect(page.getByText(/Your paid plan ended on/)).toBeVisible();
  await expect(page.getByText(/last plan was Internal/i)).toHaveCount(0);

  await endsWell(platform, {
    operations: ['billing.plan_change', 'billing.portal_open', 'billing.cancel'],
    // billing.plan_change is asserted above; advancing 90 days to period end lets retention.purge trim Jan 12 events.
    events: ['billing.cancel'],
    tasks: [],
    secrets: [pay.credential.api_key as string, pay.credential.webhook_secret as string],
  });
});

test('portal cancellation and withdrawal refund update Settings immediately', async ({
  open,
  platform,
  problems,
}) => {
  const pay = await seedBilling(platform);
  const page = await open(people.dana, { at: '/settings?section=billing' });
  problems.allow(/inline/);

  await routeCheckoutPage(page, pay);
  await page.getByTestId('billing-ask-solo').click();
  await expect(page.getByTestId('billing-plan-solo').getByTestId('waits')).toBeVisible();
  await approveLatest(page, platform);
  await page.goto('/settings?section=billing');

  const checkout = await platform.app.as.owner.ok('billing.portal_open', {});
  if (typeof checkout.url !== 'string') throw new Error('Expected checkout URL');
  const { payment_id } = await pay.completeCheckout(checkout.url, { country: 'US' });
  await platform.settle();
  await expect(page.getByTestId('billing-card')).toContainText('Active');

  // Owner cancels directly on NimerPay's portal page -> live event updates Settings.
  await pay.cancelAtPage(codonic.id);
  await platform.settle();
  await expect(page.getByText(/Ends on /)).toBeVisible();

  // Withdrawal refund ends the plan immediately -> Settings shows Internal & ended.
  expect(payment_id).toBeTruthy();
  await pay.refund(payment_id as string, { withdrawal: true });
  await platform.settle();
  await expect(page.getByTestId('billing-card')).toContainText('Internal');
  await expect(page.getByText(/Your paid plan ended/)).toBeVisible();

  await endsWell(platform, {
    operations: ['billing.plan_change', 'billing.portal_open'],
    events: ['billing.plan_change', 'billing.cancel'],
    tasks: [],
    secrets: [pay.credential.api_key as string, pay.credential.webhook_secret as string],
  });
});

test('renders Hebrew ביטול עסקה link on /sign-in with lang="he" while the API is stopped', async ({
  open,
  platform,
  problems,
}) => {
  problems.allow(/Failed to load resource|ERR_FAILED|net::ERR/);
  const page = await open(null, { at: '/about-blank-setup' }).catch(() => null);
  const target = page ?? (await open(null, { at: '/sign-in' }));
  await target.route('**/config.json', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        api_origin: origins.api,
        web_push_key: '',
        cancel_url: cancelUrl,
      }),
    });
  });
  await target.route(`${origins.api}/**`, (route) => route.abort('failed'));
  await target.goto('/sign-in');

  const link = target.getByTestId('cancel-purchase-link');
  await expect(link).toBeVisible();
  await expect(link).toHaveText('ביטול עסקה');
  await expect(link).toHaveAttribute('lang', 'he');
  await expect(link).toHaveAttribute('href', cancelUrl);

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
