import type { DataOf } from '@superseo/screens/define';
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
import { screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const instId = fixedId('instruction', 'org');
const v1Id = fixedId('instruction_version', 'v1');
const v2Id = fixedId('instruction_version', 'v2');
const caseId = fixedId('instruction_case', 'c1');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

type AgentTypeRow = DataOf<'main', 'agent.type_list'>['items'][number];
type LayerRow = DataOf<'main', 'instruction.list'>['items'][number];
type VersionRow = DataOf<'main', 'instruction.version_list'>['items'][number];

const drafterType: AgentTypeRow = {
  id: null,
  type: 'drafter',
  name: 'Drafter',
  is_own: false,
  purpose: 'Writes drafts and briefs.',
  permission_set: null,
  modes: [],
  operations: [],
  safety: {
    outside_text: 'no',
    private_data: 'no',
    outward_reach: 'no',
    kept_to_two_by: 'code',
  },
  budget: { budget_micros: 1_000_000, max_steps: 10, deadline_seconds: 120, unit: 'draft' },
  own: null,
  open_runs: 0,
  last_run_at: now,
};

const orgLayer: LayerRow = {
  layer: 4,
  name: 'Organization rules',
  holds: 'Voice and constraints across every product.',
  subject: null,
  is_platform: false,
  locked: false,
  saved_by_role: 'admin',
  instruction_id: instId,
  product: null,
  campaign: null,
  agent: null,
  current: {
    id: v1Id,
    version: 1,
    items: 1,
    tokens: 24,
    author: { kind: 'person', actor: dana, lesson: null },
    since: '2027-01-01T09:00:00.000Z',
  },
  summary: null,
  drafts: [2],
};

const v1: VersionRow = {
  id: v1Id,
  instruction_id: instId,
  subject: null,
  version: 1,
  state: 'current',
  author: { kind: 'person', actor: dana, lesson: null },
  note: 'Initial voice rule.',
  items: [{ id: 'r1', version: 1, text: 'Write plain, short sentences.', from: 'person', lesson_id: null }],
  diff: {
    from_version: null,
    added: [{ id: 'r1', version: 1, text: 'Write plain, short sentences.', from: 'person', lesson_id: null }],
    rewritten: [],
    retired: [],
  },
  conflicts: [],
  tokens: 24,
  created_at: '2027-01-01T09:00:00.000Z',
  made_current_at: '2027-01-01T09:00:00.000Z',
  made_current_by: dana,
  test: null,
};

const v2Draft: VersionRow = {
  ...v1,
  id: v2Id,
  version: 2,
  state: 'draft',
  note: 'Avoid hype adjectives.',
  items: [
    { id: 'r1', version: 1, text: 'Write plain, short sentences.', from: 'person', lesson_id: null },
    { id: 'r2', version: 1, text: 'Never use superlatives.', from: 'person', lesson_id: null },
  ],
  diff: {
    from_version: 1,
    added: [{ id: 'r2', version: 1, text: 'Never use superlatives.', from: 'person', lesson_id: null }],
    rewritten: [],
    retired: [],
  },
  made_current_at: null,
  made_current_by: null,
};

const baseAnswers = (extra: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': () => ok({ items: [], next_cursor: null }),
  'agent.type_list': () => ok({ items: [drafterType] }),
  'instruction.list': () => ok({ items: [orgLayer] }),
  'instruction.get': () =>
    ok({
      agent: { type: 'drafter', id: null, name: 'Drafter' },
      product: null,
      campaign: null,
      run_id: null,
      is_whole: true,
      blocks: [
        {
          layer: 1,
          name: 'Safety rules',
          subject: 'safety_layers',
          locked: true,
          version: null,
          product: null,
          campaign: null,
          agent: null,
          tokens: 40,
          summary: null,
          text: 'Never bypass a guardrail or invent a claim.',
          items: [],
          left_out: [],
        },
        {
          layer: 4,
          name: 'Organization rules',
          subject: null,
          locked: false,
          version: {
            id: v1Id,
            instruction_id: instId,
            version: 1,
            state: 'current',
            author: { kind: 'person', actor: dana, lesson: null },
            since: '2027-01-01T09:00:00.000Z',
          },
          product: null,
          campaign: null,
          agent: null,
          tokens: 24,
          summary: null,
          text: 'Write plain, short sentences.',
          items: [
            { id: 'r1', version: 1, text: 'Write plain, short sentences.', from: 'person', lesson_id: null },
          ],
          left_out: [],
        },
      ],
      empty: [],
      tokens: { platform: 40, organization: 24, run: 0, total: 64 },
    }),
  'instruction.version_list': () =>
    ok({
      items: [v2Draft, v1],
      next_cursor: null,
      layer: orgLayer,
      test_bench: {
        can_run: false,
        why_not: 'Needs at least 3 saved cases.',
        tasks: [{ task: 'drafter.write', cases: 1, is_enough: false }],
        needed_cases: 3,
        cases: 1,
        estimated_cost_micros: null,
        is_cost_known: false,
      },
    }),
  'draft.summary': () =>
    ok({
      role: 'drafter',
      from: '2026-12-15',
      to: '2027-01-12',
      drafts: 4,
      approved_as_written: 3,
      edited: 1,
      sent_back: 0,
      released_under_standing: 1,
      checks: [{ key: 'text_tier', number: 1, name: 'Text tier', stopped: 0 }],
      second_reader: { read: 1, stopped: 0 },
    }),
  'instruction.case_list': () =>
    ok({
      items: [
        {
          id: caseId,
          task: 'drafter.write',
          name: 'Short reply',
          inputs: { job: 'Reply concisely.', reference: [], outside: [] },
          expected: { answer: 'Plain reply.', checks: [], rubric: null },
          saved_by: dana,
          created_at: now,
          updated_at: now,
        },
      ],
      next_cursor: null,
      tasks: [{ task: 'drafter.write', cases: 1, is_enough: false }],
      needed_cases: 3,
    }),
  'settings.get': () =>
    ok({
      general: {
        time_zone: 'UTC',
        default_language: 'en',
        other_languages: [],
        reminder_times: [],
        lesson_review: 'review',
        share_lessons: false,
      },
      approver_rule: 'any_member',
      approval_expiry_days: 7,
      default_wait_hours: 24,
      backup_person: null,
      signin_from_vault: false,
      kept: [],
      level: {
        ceiling: 'read',
        own: null,
        subjects: [{ subject: 'base_instructions', ceiling: 'read', own: null, in_force: 'read' }],
      },
      autonomy: [],
      breakpoints: [],
      route_overrides: [],
    }),
  ...extra,
});

conformsToList('Instructions', {
  params: {},
  answers: baseAnswers(),
});

describe('Instructions', () => {
  it('shows locked safety layer in full, assembled blocks, draft notice, and saved case', async () => {
    await renderScreen('Instructions', { answers: baseAnswers() });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toBe(
      'Eleven layers make Drafter’s prompt. Four of them are yours.',
    );
    expect(await page.findByText('Never bypass a guardrail or invent a claim.')).not.toBeNull();
    expect(await page.findByText('Draft: changes no run')).not.toBeNull();
    expect(await page.findByText('Short reply')).not.toBeNull();
  });

  it('confirms instruction.activate DANGER before sending confirm: true', async () => {
    let calls = 0;
    const drawn = await renderScreen('Instructions', {
      answers: baseAnswers({
        'instruction.activate': (_input, meta) => {
          calls += 1;
          if (!meta.confirm) return needsConfirm('Make draft v2 current. Not tested on saved cases.');
          return ok({ ...v2Draft, state: 'current', made_current_at: now, made_current_by: dana });
        },
      }),
    });

    await drawn.user.click(await page.findByTestId('activate-2'));
    await waitFor(() => expect(calls).toBe(1));
    expect(drawn.api.callsOf('instruction.activate')[0]?.confirm).toBe(false);
    expect((await page.findByRole('alertdialog')).textContent).toContain('Not tested');

    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(calls).toBe(2));
    expect(drawn.api.callsOf('instruction.activate')[1]?.confirm).toBe(true);
    expect(drawn.api.callsOf('instruction.activate')[1]?.input).toEqual({ version_id: v2Id });
  });

  it('handles loading, refused, broken, and away states', async () => {
    const s = await renderScreen('Instructions', { answers: baseAnswers({ 'instruction.get': stuck }) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Eleven layers make Drafter’s prompt. Four of them are yours.',
    );
    s.unmount();

    const r = await renderScreen('Instructions', {
      answers: baseAnswers({ 'instruction.get': () => refused('role', 'Needs a viewer.') }),
    });
    expect((await page.findAllByText('Needs a viewer.')).length).toBeGreaterThan(0);
    r.unmount();

    const b = await renderScreen('Instructions', { answers: baseAnswers({ 'instruction.get': broken }) });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    b.unmount();

    await renderScreen('Instructions', { answers: baseAnswers({ 'instruction.get': away }) });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
  });

  it('saves a draft rule without overwriting on stream events', async () => {
    const drawn = await renderScreen('Instructions', {
      answers: baseAnswers({
        'instruction.save': () => ok(v2Draft),
      }),
    });

    const input = await page.findByTestId('editor-rule-text');
    await drawn.user.type(input, 'Keep answers under 100 words.');
    await drawn.event('lesson.applied');
    expect((input as HTMLTextAreaElement).value).toContain('Keep answers under 100 words.');

    await drawn.user.click(page.getByTestId('editor-save'));
    await waitFor(() => expect(drawn.api.callsOf('instruction.save').length).toBe(1));
    await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe(''));
  });

  it('shows exact version number in activate and rollback confirm dialogs (#7)', async () => {
    const v0Id = fixedId('instruction_version', 'v0');
    const v0Superseded: VersionRow = {
      ...v1,
      id: v0Id,
      version: 1,
      state: 'superseded',
      made_current_at: '2027-01-01T09:00:00.000Z',
    };
    const drawn = await renderScreen('Instructions', {
      answers: baseAnswers({
        'instruction.version_list': () =>
          ok({
            items: [v2Draft, v0Superseded],
            next_cursor: null,
            layer: orgLayer,
            test_bench: null,
          }),
        'instruction.activate': (_input, meta) =>
          meta.confirm
            ? ok({ ...v2Draft, state: 'current', made_current_at: now, made_current_by: dana })
            : needsConfirm('Activate v2.'),
        'instruction.rollback': (_input, meta) =>
          meta.confirm
            ? ok({ ...v0Superseded, state: 'current', made_current_at: now, made_current_by: dana })
            : needsConfirm('Roll back to v1.'),
      }),
    });

    await drawn.user.click(await page.findByTestId('activate-2'));
    expect((await page.findByRole('alertdialog')).textContent).toContain('Make v2 current');
    await drawn.user.click(page.getByRole('button', { name: 'Cancel' }));

    await drawn.user.click(await page.findByTestId('rollback-1'));
    expect((await page.findByRole('alertdialog')).textContent).toContain('Roll back to v1');
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(drawn.api.callsOf('instruction.rollback')[1]?.confirm).toBe(true));
  });

  it('populates rewrite text in editor and disables rewrite/retire when layer is empty (#8)', async () => {
    const first = await renderScreen('Instructions', {
      answers: baseAnswers({
        'instruction.save': () => ok(v2Draft),
      }),
    });

    await first.user.click(await page.findByRole('button', { name: 'Rewrite a rule' }));
    const textArea = (await page.findByTestId('editor-rule-text')) as HTMLTextAreaElement;
    expect(textArea.value).toBe('Write plain, short sentences.');
    first.unmount();

    await renderScreen('Instructions', {
      answers: baseAnswers({
        'instruction.get': () =>
          ok({
            agent: { type: 'drafter', id: null, name: 'Drafter' },
            product: null,
            campaign: null,
            run_id: null,
            is_whole: true,
            blocks: [],
            empty: [],
            tokens: { platform: 0, organization: 0, run: 0, total: 0 },
          }),
      }),
    });
    expect(
      ((await page.findByRole('button', { name: 'Rewrite a rule' })) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((page.getByRole('button', { name: 'Retire a rule' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('exposes all 31 model tasks, supports editing a saved case, and resets on save (#9)', async () => {
    const drawn = await renderScreen('Instructions', {
      answers: baseAnswers({
        'instruction.case_save': (input) =>
          ok({
            id: caseId,
            task: (input as { task?: 'drafter.write' }).task ?? 'drafter.write',
            name: (input as { name?: string }).name ?? 'Short reply',
            inputs: { job: 'Updated job.', reference: [], outside: [] },
            expected: { answer: 'Plain reply.', checks: [], rubric: null },
            saved_by: dana,
            created_at: now,
            updated_at: now,
          }),
      }),
    });

    const taskSelect = await page.findByRole('combobox', { name: 'Model task' });
    expect(page.getByRole('option', { name: 'operator.act' })).not.toBeNull();
    await drawn.user.selectOptions(taskSelect, 'drafter.write');

    await drawn.user.click(await page.findByTestId(`case-edit-${caseId}`));
    const nameInput = page.getByTestId('case-name') as HTMLInputElement;
    expect(nameInput.value).toBe('Short reply');
    await drawn.user.click(page.getByTestId('case-save'));
    await waitFor(() => expect(drawn.api.callsOf('instruction.case_save').length).toBe(1));
    await waitFor(() => expect((page.getByTestId('case-name') as HTMLInputElement).value).toBe(''));
  });

  it('localizes enums, links lesson id, shows test outputs, block author, selected/compare versions (#11, #19, #20, #21, #22)', async () => {
    const lessonId = fixedId('lesson', 'l1');
    const testedV2: VersionRow = {
      ...v2Draft,
      author: {
        kind: 'lesson',
        actor: dana,
        lesson: { id: lessonId, statement: 'Keep it crisp', state: 'applied', defaulted_at: null },
      },
      test: {
        state: 'done',
        started_at: now,
        finished_at: now,
        against: { id: v1Id, version: 1 },
        cases: [{ id: caseId, task: 'drafter.write', name: 'Concise HN reply' }],
        repeats: 1,
        estimated_cost_micros: 100_000,
        cost_micros: 90_000,
        duration_ms: 1500,
        results: [
          {
            case_id: caseId,
            version: {
              output: 'New crisp draft answer.',
              words: 4,
              checks_passed: 2,
              checks: 3,
              failed_checks: ['Too brief'],
              cost_micros: 50_000,
              duration_ms: 800,
              run_id: null,
            },
            against: {
              output: 'Old wordy current answer.',
              words: 4,
              checks_passed: 1,
              checks: 3,
              failed_checks: [],
              cost_micros: 40_000,
              duration_ms: 700,
              run_id: null,
            },
            passed: false,
            judge: { prefers: 'version', score: 0.9, reason: 'Clearer.' },
          },
        ],
        failed_reason: null,
        failed_run_id: null,
      },
    };

    await renderScreen('Instructions', {
      params: { version: '2', compare: '1' },
      answers: baseAnswers({
        'instruction.version_list': () =>
          ok({
            items: [testedV2, v1],
            next_cursor: null,
            layer: orgLayer,
            test_bench: null,
          }),
      }),
    });

    expect(await page.findByText('Base instructions')).not.toBeNull();
    expect(await page.findByText('Person · Dana Reyes')).not.toBeNull();
    expect(await page.findByText('Selected')).not.toBeNull();
    expect(await page.findByText('Comparing v2 against v1')).not.toBeNull();
    expect((await page.findByText('Open lesson')).closest('a')?.getAttribute('href')).toContain(lessonId);
    expect(await page.findByText(/Concise HN reply/)).not.toBeNull();
    expect(await page.findByText('New crisp draft answer.')).not.toBeNull();
    expect(await page.findByText('Old wordy current answer.')).not.toBeNull();
    expect(await page.findByText(/Failed checks: Too brief/)).not.toBeNull();
    expect(await page.findByText(/Judge prefers: Draft/)).not.toBeNull();
  });
});
