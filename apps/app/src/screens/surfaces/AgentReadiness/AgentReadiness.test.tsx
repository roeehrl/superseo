import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { sampleShareSchema } from '@superseo/api-contract/ops/main/sample';
import {
  auditSchema,
  findingSchema,
  installPathSchema,
  pullRequestSchema,
  trialSchema,
} from '@superseo/api-contract/ops/main/source';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const hopsesh = fixedId('product', 'hopsesh');
const pathId = fixedId('install_path', 'brew');
const pathId2 = fixedId('install_path', 'npm');
const trialId = fixedId('trial', '1');
const trialStoppedId = fixedId('trial', '2');
const trialFailedId = fixedId('trial', '3');
const trialRunningId = fixedId('trial', '4');
const trialQueuedId = fixedId('trial', '5');
const prId = fixedId('placement', 'pr1');
const transcriptId = fixedId('file', 'transcript1');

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
          rule: 'Requires signed release tags.',
          gate: {
            says: 'Needs 100 GitHub stars.',
            state: 'blocked_on',
            opens_on: null,
            needs: '100 GitHub stars',
          },
        },
        {
          ...record(installPathSchema, {
            id: pathId2,
            product_id: hopsesh,
            kind: 'npm',
            name: 'hopsesh-cli',
            install_line: 'npm install -g hopsesh-cli',
            state: 'gate_not_met',
            last_test: {
              at: '2027-01-12T07:00:00.000Z',
              systems: [{ system: 'linux-x64', result: 'failed' }],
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
          id: trialStoppedId,
          product_id: hopsesh,
          agent: 'codex',
          state: 'finished',
          result: 'stopped',
          stopped_at: 'Missing auth flag in docs',
          cost_micros: 520_000,
        }),
        record(trialSchema, {
          id: trialFailedId,
          product_id: hopsesh,
          agent: 'cursor',
          state: 'failed',
          result: null,
          failed_reason: 'Sandbox container crashed',
          cost_micros: 120_000,
        }),
        record(trialSchema, {
          id: trialRunningId,
          product_id: hopsesh,
          agent: 'claude-code',
          state: 'running',
          result: null,
          cost_micros: 0,
        }),
        record(trialSchema, {
          id: trialQueuedId,
          product_id: hopsesh,
          agent: 'codex',
          state: 'queued',
          result: null,
          cost_micros: 0,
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
  'source.audit_get': ok(
    sample('source.audit_get', { audit: null, findings: [], findings_total: 0, speed: [] }),
  ),
  'source.finding_list': ok(sample('source.finding_list', { items: [], next_cursor: null })),
  'venue.listing_list': ok(sample('venue.listing_list', { items: [], next_cursor: null })),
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

  it('shows trial pass count across all pages, translated labels, unique step anchors, rules, gates, and failed vs stopped distinction', async () => {
    await renderScreen('AgentReadiness', { params: { product: 'hopsesh' }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /1 of 2 coding agents/i })).toBeTruthy();
    expect(page.getByText('codonic/tap/hopsesh')).toBeTruthy();
    expect(page.getByText('Homebrew tap')).toBeTruthy();
    expect(page.getByText('Gate not met')).toBeTruthy();
    expect(page.getByText('Requires signed release tags.')).toBeTruthy();
    expect(page.getByText('Waiting on: 100 GitHub stars')).toBeTruthy();
    expect(page.getByTestId(`step-${pathId}-1`)).toBeTruthy();
    expect(page.getByTestId(`step-${pathId2}-1`)).toBeTruthy();
    // Distinct failed vs stopped vs running vs queued states
    expect(page.getByText('Missing auth flag in docs')).toBeTruthy();
    expect(page.getByText('Sandbox container crashed')).toBeTruthy();
    expect(page.getByText('Failed (platform)')).toBeTruthy();
    expect(page.getByText('Running')).toBeTruthy();
    expect(page.getByText('Queued')).toBeTruthy();
    expect(page.getByText('Document auth flag in README')).toBeTruthy();
    expect(page.getByText('Open')).toBeTruthy();
  });

  it('fetches subsequent trial pages via useEveryPage before showing headline count', async () => {
    let pageCalls = 0;
    const drawn = await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.trial_list': () => {
          pageCalls += 1;
          if (pageCalls === 1) {
            return ok(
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
                ],
                next_cursor: 'page-2',
              }),
            );
          }
          return ok(
            sample('source.trial_list', {
              items: [
                record(trialSchema, {
                  id: trialStoppedId,
                  product_id: hopsesh,
                  agent: 'codex',
                  state: 'finished',
                  result: 'stopped',
                  cost_micros: 520_000,
                }),
              ],
              next_cursor: null,
            }),
          );
        },
      },
    });
    expect(await page.findByRole('heading', { level: 1, name: /1 of 2 coding agents/i })).toBeTruthy();
    expect(drawn.api.callsOf('source.trial_list').length).toBeGreaterThanOrEqual(2);
  });

  it('opens trial drawer with model, instruction, check_command, transcript_file_id, and withheld LevelPlaceholder', async () => {
    const drawn = await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.trial_get': ok(
          record(trialSchema, {
            id: trialId,
            product_id: hopsesh,
            agent: 'claude-code',
            model: 'claude-sonnet-4',
            instruction: 'Install hopsesh using public docs only.',
            check_command: 'hopsesh --version',
            transcript_file_id: transcriptId,
            state: 'finished',
            result: 'succeeded',
            cost_micros: 450_000,
          }),
          {
            placeholder: [{ subject: 'run_trace', level_needed: 'read' }],
          },
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`trial-open-${trialId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('source.trial_get')).toHaveLength(1);
    });
    expect(await page.findByTestId('trial-drawer')).toBeTruthy();
    expect(page.getByText('claude-sonnet-4')).toBeTruthy();
    expect(page.getByText('Install hopsesh using public docs only.')).toBeTruthy();
    expect(page.getByText('hopsesh --version')).toBeTruthy();
    expect(page.getByText(transcriptId)).toBeTruthy();
    expect(page.getByTestId('hidden-run_trace')).toBeTruthy();
  });

  it('omits empty check_command on source.trial_start and requires DANGER confirm before sending confirm: true', async () => {
    let calls = 0;
    const drawn = await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.trial_start': () => {
          calls += 1;
          if (calls === 1) return needsConfirm('Start coding-agent trial', 2_000_000);
          return ok(
            record(trialSchema, {
              id: fixedId('trial', 'new'),
              product_id: hopsesh,
              agent: 'claude-code',
              state: 'queued',
            }),
          );
        },
      },
    });
    fireEvent.click(await page.findByTestId('start-trial'));
    fireEvent.click(await page.findByTestId('submit-trial'));
    await waitFor(() => {
      expect(page.getByTestId('confirm-yes')).toBeTruthy();
    });
    const first = drawn.api.callsOf('source.trial_start')[0];
    expect(first?.confirm).not.toBeTruthy();
    expect(first?.input).toEqual({
      product_id: hopsesh,
      agent: 'claude-code',
      kind: 'install',
    });
    fireEvent.click(page.getByTestId('confirm-yes'));
    await waitFor(() => {
      expect(drawn.api.callsOf('source.trial_start')).toHaveLength(2);
    });
    expect(drawn.api.callsOf('source.trial_start')[1]?.confirm).toBe(true);
    expect(await page.findByText('Agent test queued.')).toBeTruthy();
  });

  it('saves a new install path via source.install_save', async () => {
    const drawn = await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.install_save': ok(
          record(installPathSchema, {
            id: fixedId('install_path', 'new'),
            product_id: hopsesh,
            kind: 'homebrew_tap',
            name: 'codonic/tap/new',
            install_line: 'brew install codonic/tap/new',
            check_command: 'hopsesh --version',
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId('add-install-path'));
    fireEvent.change(await page.findByTestId('path-name'), { target: { value: 'codonic/tap/new' } });
    fireEvent.change(page.getByTestId('path-line'), { target: { value: 'brew install codonic/tap/new' } });
    fireEvent.change(page.getByTestId('path-check'), { target: { value: 'hopsesh --version' } });
    fireEvent.click(page.getByTestId('save-path'));
    await waitFor(() => {
      expect(drawn.api.callsOf('source.install_save')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('source.install_save')[0]?.input).toEqual({
      product_id: hopsesh,
      kind: 'homebrew_tap',
      name: 'codonic/tap/new',
      install_line: 'brew install codonic/tap/new',
      check_command: 'hopsesh --version',
    });
    expect(await page.findByText('Install path saved.')).toBeTruthy();
  });

  it('handles loading state without fake zero counts', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: { ...answers, 'source.install_list': stuck, 'source.trial_list': stuck },
    });
    expect(
      await page.findByRole('heading', { level: 1, name: /Whether a coding agent can install hopsesh/i }),
    ).toBeTruthy();
    expect(page.queryByText(/0 of 0/i)).toBeNull();
  });

  it('handles part state on paginated list', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.install_list': ok(sample('source.install_list', { items: [], next_cursor: null }), {
          part: { n: 1, of: 2, narrow: 'Filter by state.' },
        }),
      },
    });
    expect(await page.findByTestId('part')).toBeTruthy();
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

  it('handles broken state with fault UI', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: { ...answers, 'source.install_list': broken },
    });
    expect(await page.findByTestId('fault')).toBeTruthy();
    expect(page.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('handles could not refresh keeping last reading', async () => {
    const drawn = await renderScreen('AgentReadiness', { params: { product: 'hopsesh' }, answers });
    expect(await page.findByText('codonic/tap/hopsesh')).toBeTruthy();
    drawn.api.answer({ 'source.install_list': broken });
    await drawn.event('run.finished', { kind: 'agent_runs', id: trialId });
    expect(await page.findByTestId('not-refreshed')).toBeTruthy();
    expect(page.getByText('codonic/tap/hopsesh')).toBeTruthy();
  });

  it('handles offline state showing fault UI', async () => {
    await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: { ...answers, 'source.install_list': away },
    });
    expect(await page.findByTestId('fault')).toBeTruthy();
  });

  it('refetches trials on run.* event', async () => {
    const drawn = await renderScreen('AgentReadiness', { params: { product: 'hopsesh' }, answers });
    await page.findByText('codonic/tap/hopsesh');
    const before = drawn.api.callsOf('source.trial_list').length;
    await drawn.event('run.finished', { kind: 'agent_runs', id: trialId });
    await waitFor(() => {
      expect(drawn.api.callsOf('source.trial_list').length).toBeGreaterThan(before);
    });
  });

  it('loads source.audit_get and source.finding_list for engine answers alongside oss', async () => {
    const ansFindingId = fixedId('finding', 'ans1');
    const drawn = await renderScreen('AgentReadiness', {
      params: { product: 'hopsesh' },
      answers: {
        ...answers,
        'source.audit_get': (input: { engine?: string }) =>
          ok(
            sample('source.audit_get', {
              audit: record(auditSchema, {
                id: fixedId('audit', input.engine ?? 'answers'),
                product_id: hopsesh,
                engine: input.engine === 'oss' ? 'oss' : 'answers',
                state: 'finished',
                counts: { pass: 10, warn: 2, fail: 1, not_applicable: 0, could_not_check: 0 },
              }),
              findings: [],
              findings_total: 0,
              speed: [],
            }),
          ),
        'source.finding_list': (input: { engine?: string }) =>
          ok(
            sample('source.finding_list', {
              items:
                input.engine === 'answers'
                  ? [
                      record(findingSchema, {
                        id: ansFindingId,
                        engine: 'answers',
                        check: 'llms_txt',
                        result: 'pass',
                        what: 'llms.txt served at root.',
                      }),
                    ]
                  : [],
              next_cursor: null,
            }),
          ),
      },
    });
    expect(await page.findByTestId(`answers-finding-${ansFindingId}`)).toBeTruthy();
    expect(page.getByText('llms.txt served at root.')).toBeTruthy();
    expect(drawn.api.callsOf('source.audit_get')[0]?.input).toMatchObject({ engine: 'answers' });
    expect(
      drawn.api
        .callsOf('source.finding_list')
        .some((c) => c.input && (c.input as { engine?: string }).engine === 'answers'),
    ).toBe(true);
  });
});
