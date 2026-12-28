/** Renders every built screen of the main app in the RTL pseudo-locale to catch leaked unmarked text. */
import { modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { standingTripRules } from '@superseo/api-contract/manifest/standing-kinds';
import { loadEveryWord, untranslated } from '@superseo/i18n/testing';
import type { ParamValue } from '@superseo/screens/define';
import { fixedId } from '@superseo/screens/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../src/screens/app.generated.ts';
import { renderScreen } from '../src/screens/testing.generated.ts';

vi.setConfig({ testTimeout: 120_000 });

const sampleParams: Readonly<Record<string, ParamValue>> = {
  approval: fixedId('approval', 'pseudo'),
  draft: fixedId('draft', 'pseudo'),
  standing: fixedId('standing_approval', 'pseudo'),
  product: 'mrfix',
  lead: fixedId('lead', 'pseudo'),
  sequence: fixedId('sequence', 'pseudo'),
  revision: fixedId('revision', 'pseudo'),
  run: fixedId('run', 'pseudo'),
  venue: fixedId('venue', 'pseudo'),
  session: fixedId('browser_session', 'pseudo'),
  thread: fixedId('mail_thread', 'pseudo'),
  item: fixedId('plan_item', 'pseudo'),
  campaign: fixedId('campaign', 'pseudo'),
  prompt: fixedId('prompt', 'pseudo'),
  opportunity: fixedId('opportunity', 'pseudo'),
  placement: fixedId('placement', 'pseudo'),
  insight: fixedId('insight', 'pseudo'),
};

/** Brand names, sample identities, monograms, shortcut glyphs, and machine tokens that are not UI copy. */
const allowed = [
  'SuperSEO',
  'superseo',
  'Codonic',
  'Tidewater',
  'MrFix',
  'Pad',
  'Hopsesh',
  'Dana Reyes',
  'Sample owner',
  'SO',
  'DR',
  'Le',
  'K',
  'app.superseo.test',
  'https://api.superseo.test/mcp',
  '"type": "http"',
  'type": http"',
  'url":',
  'mrfix',
  ...standingTripRules.map((rule) => rule.key),
  ...modelTasks.map((task) => task.key),
];

beforeAll(async () => {
  await loadEveryWord('pseudo');
});

describe('main app pseudo-locale rendering', () => {
  it('covers all 72 built screens', () => {
    expect(app.screens.length).toBeGreaterThanOrEqual(72);
  });

  it.each(app.screens)('renders $name with dir="rtl" and no leaked English copy', async (screen) => {
    const params: Record<string, ParamValue> = {};
    for (const param of screen.params) {
      if (param.in === 'path' && param.required) {
        params[param.name] = sampleParams[param.name] ?? fixedId(param.name, 'pseudo');
      }
    }
    const isPublic = screen.role === 'anyone';
    const drawn = await renderScreen(screen.name as never, {
      params: params as never,
      person: isPublic ? null : 'owner',
      framed: true,
      locale: 'pseudo',
      width: screen.shell === 'phone' ? 'phone' : 'wide',
      onPhone: screen.shell === 'phone',
      allowUnanswered: true,
    });
    expect(drawn.container.querySelector('[dir="rtl"]')).not.toBeNull();
    expect(untranslated(drawn.container.textContent ?? '', allowed)).toBe('');
  });
});
