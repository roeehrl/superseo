/**
 * What a page must never do, whatever it is tested for: break its content security policy, throw, or write an
 * error to the console. Every context of a test is watched, and the test fails with what was heard.
 */
import type { BrowserContext, ConsoleMessage } from '@playwright/test';
import { apiOf } from './addresses.ts';

export interface Problems {
  readonly heard: readonly string[];
  /** For a test that makes a fault on purpose: what fits is expected from now on. */
  allow(pattern: RegExp): void;
}

/** A binding cannot be called before the first script of a page, and the console can. */
const mark = 'superseo-e2e: refused by the policy: ';

function sayRefusals(words: string): void {
  document.addEventListener('securitypolicyviolation', (event) => {
    console.error(
      `${words}${event.effectiveDirective} ${event.blockedURI || 'inline'} at ${event.sourceFile}:${event.lineNumber}`,
    );
  });
}

/**
 * Chromium writes a line for each answer of 400 and more. An API refuses with such a code on purpose, and the
 * page shows the refusal. A fault of a server, and a file of the page that is missing, stay problems.
 */
function isRefusal(message: ConsoleMessage): boolean {
  if (!/^Failed to load resource: the server responded with a status of 4\d\d\b/.test(message.text()))
    return false;
  const { url } = message.location();
  return Object.values(apiOf).some((origin) => url.startsWith(`${origin}/`));
}

export function createProblems(): Problems & { watch(context: BrowserContext): Promise<void> } {
  const heard: string[] = [];
  const allowed: RegExp[] = [];
  const hear = (text: string) => {
    if (!allowed.some((pattern) => pattern.test(text))) heard.push(text);
  };
  return {
    heard,
    allow: (pattern) => void allowed.push(pattern),
    async watch(context) {
      context.on('console', (message) => {
        if (message.type() !== 'error' || isRefusal(message)) return;
        const { url, lineNumber } = message.location();
        hear(`${message.page()?.url() ?? 'a worker'} wrote: ${message.text()} (${url}:${lineNumber})`);
      });
      context.on('weberror', (error) => {
        hear(`${error.page()?.url() ?? 'a page'} threw: ${error.error().stack ?? error.error().message}`);
      });
      context.on('page', (page) => {
        page.on('crash', () => {
          hear(`${page.url()} crashed. Most often the machine had no memory left: see \`dmesg\``);
        });
      });
      await context.addInitScript(sayRefusals, mark);
    },
  };
}
