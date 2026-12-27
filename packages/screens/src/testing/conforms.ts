/**
 * What the screen list promises of every screen, tested the same way for all of them:
 *
 *   conformsToList('Lessons', { params: { lesson }, answers });
 *
 * `answers` are those of a page with something in every part of it, so that each mark has its anchor.
 */
import { act, screen as page } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { roleReaches } from '../data/use-act.ts';
import { addressOf, type ParamValue } from '../define/address.ts';
import { type AppDefinition, type ScreenInfo, screenOf } from '../define/app.ts';
import type { Server } from '../define/types.ts';
import { type Rendered, type RenderOptions, renderPage } from './render.tsx';

export type ConformOptions<Of extends Server> = Pick<
  RenderOptions<Of>,
  'answers' | 'auth' | 'params' | 'onPhone'
>;

/** `decided-<id>` stands for every anchor that begins so. */
const patternOf = (mark: string) =>
  new RegExp(`^${mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/<[^>]+>/g, '.+')}$`);

const testIds = () =>
  [...document.querySelectorAll<HTMLElement>('[data-testid]')].map((one) => one.dataset.testid ?? '');

/** What the shapes of the page say to a screen reader. Colours need a browser, and the gallery measures them. */
export async function expectNoViolation(container: Element): Promise<void> {
  // axe waits by the clock of the page, which the drawing of React must not see as its own work.
  const { violations } = await act(() =>
    axe.run(container, { rules: { region: { enabled: false }, 'color-contrast': { enabled: false } } }),
  );
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.html) }))).toEqual([]);
}

const wrongFor = (type: string, isListed: boolean): string | null => {
  if (type === 'enum' || isListed) return 'no-such-value';
  if (type === 'text' || type === 'key') return null;
  return type === 'boolean' ? 'perhaps' : 'not-a-value';
};

/** The controls of the page that make a call which this role may not make. */
function outOfReach<Of extends Server>(app: AppDefinition, role: string, { anchors }: Rendered<Of>) {
  return anchors.all().filter(({ call }) => {
    const rule = call === undefined ? undefined : app.operations[call.operation];
    return rule !== undefined && !roleReaches(app.server, role, rule[2]);
  });
}

export function conforms<Of extends Server>(
  app: AppDefinition,
  name: string,
  options: ConformOptions<Of>,
): void {
  const screen: ScreenInfo | undefined = screenOf(app, name);
  if (screen === undefined) throw new Error(`There is no screen ${name}`);
  const widths = screen.shell === 'phone' ? (['phone'] as const) : (['wide', 'phone'] as const);
  const lowest = screen.role === 'anyone' ? null : screen.role;
  const draw = (more: Partial<RenderOptions<Of>> = {}) =>
    renderPage<Of>(app, name, { ...options, person: lowest === null ? null : 'owner', ...more });

  describe(`${name} as the screen list says it`, () => {
    it('has one title, and a name in the tab', async () => {
      const { platform } = await draw();
      expect(page.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(platform.seen.title()).not.toBe('');
    });

    if (lowest !== null)
      it(`lets ${lowest} see it, and says what the controls out of their reach need`, async () => {
        const drawn = await draw({ person: lowest });
        const beyond = outOfReach(app, lowest, drawn);
        const open = beyond.filter(({ isAt }) => {
          const element = [...document.querySelectorAll('*')].find((one) => isAt(one));
          return element?.closest('[aria-disabled="true"], [disabled]') == null;
        });
        expect(open.map(({ label, call }) => `${label}: ${call?.operation}`)).toEqual([]);
        if (beyond.length > 0) expect(document.body.textContent).toContain('Needs ');
      });

    if (screen.marks.length > 0)
      it('has an anchor for each of its marks', async () => {
        await draw();
        const found = testIds();
        const missing = screen.marks.filter((mark) => !found.some((id) => patternOf(mark).test(id)));
        expect(missing).toEqual([]);
      });

    for (const width of widths)
      it(`reads well without eyes, ${width === 'wide' ? 'at 1440 points' : 'on 390 points'}`, async () => {
        const { container } = await draw({ width });
        await expectNoViolation(container);
      });

    it('drops a parameter that it does not know', async () => {
      const address = addressOf(screen, options.params as Readonly<Record<string, ParamValue | undefined>>);
      await draw({ address: `${address}${address.includes('?') ? '&' : '?'}no_such_parameter=1` });
      expect(testIds()).not.toContain('wrong-params');
    });

    for (const param of screen.params) {
      const wrong =
        param.in === 'path' || param.required === true
          ? null
          : wrongFor(param.type, param.values !== undefined);
      if (wrong === null) continue;
      it(`opens the default for a wrong ${param.name}, and says so`, async () => {
        const address = addressOf(screen, {
          ...(options.params as Readonly<Record<string, ParamValue | undefined>>),
          [param.name]: wrong,
        });
        await draw({ address });
        expect(testIds()).toContain('wrong-params');
      });
    }
  });
}
