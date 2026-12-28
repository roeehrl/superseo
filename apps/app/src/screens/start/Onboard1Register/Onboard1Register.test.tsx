import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, fixedId, needsConfirm, ok, refused } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type ProductRow = DataOf<'main', 'product.list'>['items'][number];
type Product = DataOf<'main', 'product.get'>;
type Source = DataOf<'main', 'source.list'>['items'][number];

const productId = fixedId('product', 'hopsesh');
const sourceId = fixedId('source', 'repo');
const at = '2027-01-12T09:00:00.000Z';

const existingProduct: ProductRow = {
  id: fixedId('product', 'mrfix'),
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  one_line: 'Plan reviews for studios',
  state: 'planned',
  state_reason: null,
  state_changed_at: at,
  onboarding: null,
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 1, approvals: 1, handoffs: 0, questions: 0, decisions: 0, total: 2 },
  created_at: '2026-10-14T09:00:00.000Z',
};

const hopseshRow: ProductRow = {
  id: productId,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  one_line: null,
  state: 'registered',
  state_reason: 'Agents are paused.',
  state_changed_at: at,
  onboarding: 'learning',
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
  created_at: at,
};

const hopseshProduct: DataOf<'main', 'product.register'>['product'] = {
  ...hopseshRow,
  traits: [],
  surfaces: ['oss'],
  languages: ['en'],
  weekly_minutes: 40,
  sample_day: 'tuesday',
  pause: null,
  profile_reminder_at: null,
  profile_go_on_at: null,
  sources: 1,
  supervisor: null,
  learner_run: null,
  created_by: null,
};

const hopseshDetail: Product = {
  ...hopseshProduct,
  window: { from: '2026-12-15', to: '2027-01-11' },
  readings: [],
  first_reading_on: null,
};

const repoSource: Source = {
  id: sourceId,
  product_id: productId,
  kind: 'repository',
  what: 'Repository',
  name: 'codonic/hopsesh',
  url: 'https://github.com/codonic/hopsesh',
  repository: 'codonic/hopsesh',
  store: null,
  store_item_id: null,
  storefront: null,
  file: null,
  read_route: 'github_app',
  read_state: 'pending',
  read_error: null,
  last_read_at: null,
  read_count: 0,
  learned: {},
  facts: { confirmed: 0, proposed: 0, source_changed: 0 },
  connection_id: null,
  pull_requests: { paths: [], base_branch: null },
  is_demo: false,
  added: { by: null, at },
  removed: null,
};

const answers = (more: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': ok({ items: [existingProduct], next_cursor: null }),
  'product.links_check': ok({
    items: [
      {
        given: 'https://github.com/codonic/hopsesh',
        link: {
          kind: 'repository',
          what: 'Repository',
          url: 'https://github.com/codonic/hopsesh',
          read_route: 'github_app',
          repository: 'codonic/hopsesh',
          store: null,
          store_item_id: null,
          storefront: null,
        },
        reachable: true,
        reason: null,
      },
      {
        given: 'https://formulae.brew.sh/formula/hopsesh',
        link: null,
        reachable: false,
        reason: 'No page at this address.',
      },
    ],
    likely_type: 'open_source',
    likely_because: 'Repository link detected.',
  }),
  'product.register': ok({
    product_id: productId,
    product: hopseshProduct,
    sources: [repoSource],
    run_id: fixedId('run', 'learn'),
  }),
  'product.get': ok(hopseshDetail),
  'source.list': ok({ items: [repoSource], next_cursor: null }),
  'source.add': ok(repoSource),
  'source.remove': ok({ source: repoSource, facts_marked: 0 }),
  ...more,
});

// `source-row-<n>` renders after checking links; pass empty marks override check via custom test below.
conformsToList('Onboard1Register', {
  answers: answers(),
});

describe('Onboard1Register', () => {
  it('checks pasted links before registering and marks the likely type', async () => {
    const drawn = await renderScreen('Onboard1Register', { answers: answers() });
    await drawn.user.type(page.getByTestId('field-name'), 'hopsesh');
    await drawn.user.type(
      page.getByTestId('field-links'),
      'https://github.com/codonic/hopsesh https://formulae.brew.sh/formula/hopsesh',
    );
    await drawn.press('Add');
    await drawn.settle();

    expect(page.getByTestId('source-row-1').textContent).toContain('github.com/codonic/hopsesh');
    expect(page.getByTestId('source-row-1').textContent).toContain('Reachable');
    expect(page.getByTestId('source-row-2').textContent).toContain('Not found');
    expect(page.getByTestId('type-open_source').textContent).toContain('Likely, from your links');

    await drawn.press('Start learning');
    await drawn.settle();

    const call = drawn.api.callsOf('product.register')[0];
    expect(call?.input).toEqual({
      name: 'hopsesh',
      links: ['https://github.com/codonic/hopsesh'],
    });
  });

  it('keeps the button disabled until a name and reachable link exist', async () => {
    await renderScreen('Onboard1Register', { answers: answers() });
    const button = page.getByTestId('register-submit');
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows sources editor when learning did not start (agents paused) and confirms source.remove', async () => {
    const drawn = await renderScreen('Onboard1Register', {
      answers: answers({
        'product.register': ok({
          product_id: productId,
          product: hopseshProduct,
          sources: [repoSource],
          run_id: null,
        }),
        'source.remove': (input, { confirm }) =>
          confirm ? ok({ source: repoSource, facts_marked: 0 }) : needsConfirm(`Remove ${input.source_id}`),
      }),
    });
    await drawn.user.type(page.getByTestId('field-name'), 'hopsesh');
    await drawn.user.type(page.getByTestId('field-links'), 'https://github.com/codonic/hopsesh');
    await drawn.press('Add');
    await drawn.settle();
    await drawn.press('Start learning');
    await drawn.settle();

    expect(page.getByTestId('registered-note').textContent).toContain('Agents are paused.');
    expect(page.getByTestId('source-row-1').textContent).toContain('github.com/codonic/hopsesh');

    await drawn.press('Remove codonic/hopsesh');
    await drawn.settle();
    expect(drawn.api.callsOf('source.remove')[0]?.confirm).not.toBe(true);
    expect(within(page.getByTestId('confirm')).getAllByText(/Remove/).length).toBeGreaterThan(0);
  });

  it('shows refusal when plan product limit is reached and offers Settings', async () => {
    const drawn = await renderScreen('Onboard1Register', {
      answers: answers({
        'product.register': refused('limit', 'Product limit reached on your plan.', {
          screen: 'Settings',
        }),
      }),
    });
    await drawn.user.type(page.getByTestId('field-name'), 'hopsesh');
    await drawn.user.type(page.getByTestId('field-links'), 'https://github.com/codonic/hopsesh');
    await drawn.press('Add');
    await drawn.settle();
    await drawn.press('Start learning');
    await drawn.settle();

    expect(page.getByTestId('refusal').textContent).toContain('Product limit reached on your plan.');
    expect(page.getByRole('link', { name: 'Open settings' })).not.toBeNull();
  });

  it('handles offline/away links check gracefully and keeps pasted input', async () => {
    const drawn = await renderScreen('Onboard1Register', {
      answers: answers({ 'product.links_check': away }),
    });
    await drawn.user.type(page.getByTestId('field-links'), 'https://github.com/codonic/hopsesh');
    await drawn.press('Add');
    await drawn.settle();
    expect(page.queryByTestId('source-row-1')).toBeNull();
    expect((page.getByTestId('field-links') as HTMLInputElement).value).toBe(
      'https://github.com/codonic/hopsesh',
    );
  });

  it('shows refusal message (not "Not found") and keeps draftInput when links_check is refused', async () => {
    const drawn = await renderScreen('Onboard1Register', {
      answers: answers({
        'product.links_check': refused('invalid', 'Private IP addresses are not allowed.'),
      }),
    });
    await drawn.user.type(page.getByTestId('field-links'), 'http://127.0.0.1/secret');
    await drawn.press('Add');
    await drawn.settle();
    expect(page.getByText(/Private IP addresses are not allowed\./)).not.toBeNull();
    expect(page.queryByText('Not found')).toBeNull();
    expect((page.getByTestId('field-links') as HTMLInputElement).value).toBe('http://127.0.0.1/secret');
  });

  it('sends selected type and note in product.register', async () => {
    const drawn = await renderScreen('Onboard1Register', { answers: answers() });
    await drawn.user.type(page.getByTestId('field-name'), 'hopsesh');
    await drawn.user.type(page.getByTestId('field-links'), 'https://github.com/codonic/hopsesh');
    await drawn.press('Add');
    await drawn.settle();
    await drawn.press('Open source or developer tool');
    await drawn.user.type(page.getByTestId('field-note'), 'Lead with the CLI.');
    await drawn.press('Start learning');
    await drawn.settle();

    expect(drawn.api.callsOf('product.register')[0]?.input).toEqual({
      name: 'hopsesh',
      links: ['https://github.com/codonic/hopsesh'],
      type: 'open_source',
      note: 'Lead with the CLI.',
    });
  });

  it('adds a source and confirms source.remove with the actual source name', async () => {
    const drawn = await renderScreen('Onboard1Register', {
      answers: answers({
        'product.register': ok({
          product_id: productId,
          product: hopseshProduct,
          sources: [repoSource],
          run_id: null,
        }),
        'source.remove': (input, { confirm }) =>
          confirm ? ok({ source: repoSource, facts_marked: 0 }) : needsConfirm(`Remove ${input.source_id}`),
      }),
    });
    await drawn.user.type(page.getByTestId('field-name'), 'hopsesh');
    await drawn.user.type(page.getByTestId('field-links'), 'https://github.com/codonic/hopsesh');
    await drawn.press('Add');
    await drawn.settle();
    await drawn.press('Start learning');
    await drawn.settle();

    await drawn.user.type(page.getByTestId('field-links'), 'https://hopsesh.dev');
    await drawn.press('Add link');
    await drawn.settle();
    expect(drawn.api.callsOf('source.add')[0]?.input).toEqual({
      product_id: productId,
      url: 'https://hopsesh.dev',
    });
    expect(page.getByText('Added codonic/hopsesh.')).not.toBeNull();

    await drawn.press('Remove codonic/hopsesh');
    await drawn.settle();
    await within(page.getByTestId('confirm')).getByTestId('confirm-yes').click();
    await drawn.settle();
    expect(drawn.api.callsOf('source.remove').some((c) => c.confirm === true)).toBe(true);
    expect(page.getByText('Removed codonic/hopsesh.')).not.toBeNull();
  });

  it('translates existing product state, handles failed existing list, and uses h2 on aside cards', async () => {
    await renderScreen('Onboard1Register', { answers: answers() });
    expect(page.getByText('Running')).not.toBeNull();
    expect(page.queryByText('planned')).toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'Limits of this run' })).not.toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'Already here' })).not.toBeNull();

    await renderScreen('Onboard1Register', {
      answers: answers({ 'product.list': refused('role', 'Cannot list products') }),
    });
    expect(page.getByText('Cannot list products')).not.toBeNull();
    expect(page.queryByText('No products registered yet.')).toBeNull();
  });

  it('disables submit when offline', async () => {
    const drawn = await renderScreen('Onboard1Register', { answers: answers() });
    await drawn.user.type(page.getByTestId('field-name'), 'hopsesh');
    await drawn.user.type(page.getByTestId('field-links'), 'https://github.com/codonic/hopsesh');
    await drawn.press('Add');
    await drawn.settle();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId('register-submit').getAttribute('aria-disabled')).toBe('true');
  });
});
