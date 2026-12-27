import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { sampleShareSchema } from '@superseo/api-contract/ops/main/sample';
import { installPathSchema, pullRequestSchema, trialSchema } from '@superseo/api-contract/ops/main/source';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const hopsesh = fixedId('product', 'hopsesh');
const pathId = fixedId('install_path', 'brew');
const trialId = fixedId('trial', '1');
const prId = fixedId('placement', 'pr1');

const hopseshRow = record(productRowSchema, {
  id: hopsesh,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  state: 'planned',
  paused: false,
  one_line: 'Move coding-agent sessions between machines.',
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [hopseshRow], next_cursor: null })),
  'source.install_list': ok(
    sample('source.install_list', {
      items: [
        {
          ...record(installPathSchema, {
            id: pathId,
            product_id: hopsesh,
            kind: 'homebrew_tap',
            name: 'codonic/tap/hopsesh',
            install_line: 'brew install codonic/tap/hopsesh',
            state: 'live',
            last_test: {
              at: '2027-01-12T07:00:00.000Z',
              systems: [{ system: 'macos-arm64', result: 'passed' }],
            },
          }),
          rule: null,
          gate: null,
        },
      ],
      next_cursor: null,
    }),
  ),
  'source.trial_list': ok(
    sample('source.trial_list', {
      items: [
        record(trialSchema, {
          id: trialId,
          product_id: hopsesh,
          agent: 'claude-code',
          state: 'finished',
          result: 'succeeded',
          cost_micros: 450_000,
        }),
        record(trialSchema, {
          id: fixedId('trial', '2'),
          product_id: hopsesh,
          agent: 'codex',
          state: 'finished',
          result: 'stopped',
          stopped_at: 'Missing auth flag in docs',
          cost_micros: 520_000,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'source.pull_request_list': ok(
    sample('source.pull_request_list', {
      items: [
        record(pullRequestSchema, {
          placement_id: prId,
          draft_id: fixedId('draft', '1'),
          title: 'Document auth flag in README',
          state: 'open',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'metric.query': ok(
    sample('metric.query', {
      items: [
        {
          ...record(metricValueSchema, { metric: 'answers.visits', name: 'llms.txt fetches', value: 18 }),
          series: null,
        },
      ],
      next_cursor: null,
    }),
  ),
  'sample.share': ok(
    sample('sample.share', {
      items: [
        record(sampleShareSchema, {
          product_id: hopsesh,
          engine: null,
          name: 'hopsesh',
          value: 0.12,
          low: 0.05,
          high: 0.22,
          count: 6,
          base: 50,
          state: 'ok',
        }),
      ],
    }),
  ),
};

describe('AgentReadiness', () => {
  conformsToList('AgentReadiness', {
    params: { product: 'hopsesh' },
    answers,
  });

  it('shows trial pass count, install paths, and pull requests', async () => {
    await renderScreen('AgentReadiness', { params: { product: 'hopsesh' }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /1 of 2 coding agents/i })).toBeTruthy();
    expect(page.getByText('codonic/tap/hopsesh')).toBeTruthy();
    expect(page.getByText('Missing auth flag in docs')).toBeTruthy();
    expect(page.getByText('Document auth flag in README')).toBeTruthy();
  });

  it('opens trial drawer on click and shows details', async () => {
    const drawn = await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.trial_get': ok(
          record(trialSchema, {
            id: trialId,
            product_id: hopsesh,
            agent: 'claude-code',
            state: 'finished',
            result: 'succeeded',
            cost_micros: 450_000,
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`trial-open-${trialId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('source.trial_get')).toHaveLength(1);
    });
    expect(await page.findByTestId('trial-drawer')).toBeTruthy();
  });

  it('handles loading state', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: { ...answers, 'source.install_list': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.install_list': ok(sample('source.install_list', { items: [], next_cursor: null })),
      },
    });
    expect(await page.findByText(/No install paths configured yet/i)).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: { ...answers, 'source.install_list': refused('not_found', 'Paths unavailable.') },
    });
    expect(await page.findByText('Paths unavailable.')).toBeTruthy();
  });

  it('handles broken state', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: { ...answers, 'source.install_list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: { ...answers, 'source.install_list': away },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });
});
