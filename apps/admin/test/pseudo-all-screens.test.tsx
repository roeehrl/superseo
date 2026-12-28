/** Renders every built screen of the admin app in the RTL pseudo-locale to catch leaked unmarked text. */
import { loadEveryWord, untranslated } from '@superseo/i18n/testing';
import type { ParamValue } from '@superseo/screens/define';
import { fixedId } from '@superseo/screens/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../src/screens/app.generated.ts';
import { renderScreen } from '../src/screens/testing.generated.ts';

vi.setConfig({ testTimeout: 120_000 });

const sampleParams: Readonly<Record<string, ParamValue>> = {
  org: fixedId('organization', 'pseudo'),
};

/** Brand names, sample identities, shortcut glyphs, and test hostnames that are not UI copy. */
const allowed = ['SuperSEO', 'Codonic', 'Tidewater', 'Sample owner', 'SO', 'K', 'app.superseo.test'];

beforeAll(async () => {
  await loadEveryWord('pseudo');
});

describe('admin app pseudo-locale rendering', () => {
  it('covers all 15 built screens', () => {
    expect(app.screens.length).toBeGreaterThanOrEqual(15);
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
      width: 'wide',
      allowUnanswered: true,
    });
    expect(drawn.container.querySelector('[dir="rtl"]')).not.toBeNull();
    expect(untranslated(drawn.container.textContent ?? '', allowed)).toBe('');
  });
});
