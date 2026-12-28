/** The route `+not-found` of both apps. Chapter 05 section 7, chapter 18a section 5. */
import { fireEvent, screen as page, render } from '@testing-library/react';
import axe from 'axe-core';
import { router } from 'expo-router';
import { afterEach, expect, it, vi } from 'vitest';
import { NotFoundPage } from '../src/define/index.ts';

afterEach(() => vi.restoreAllMocks());

it.each(['main', 'admin'] as const)('says so on the %s app, and leads to the start', async (server) => {
  const replace = vi.spyOn(router, 'replace').mockImplementation(() => {});
  render(<NotFoundPage server={server} />);
  expect(page.getByRole('heading', { level: 1 }).textContent).toBe('There is no page at this address.');
  expect(document.title).toBe('There is no page at this address. · SuperSEO');
  fireEvent.click(page.getByRole('button', { name: 'Go to the start' }));
  expect(replace).toHaveBeenCalledWith('/');
  const { violations } = await axe.run(document.body, { rules: { 'html-has-lang': { enabled: false } } });
  expect(violations).toEqual([]);
});
