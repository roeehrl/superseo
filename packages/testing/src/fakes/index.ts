import { z } from 'zod';

/**
 * The outside edges, and the file of each one's fake. Chapter 26 section 2, "The fakes", with the edges that
 * the chapter names in its text and not in its table: the heartbeat's checker, a webhook's address and the broker.
 *
 * One file for one edge: src/fakes/<key>.ts, imported as @superseo/testing/fakes/<key>. It exports a
 * factory, createFake<Edge>(...), that returns the same interface the real adapter implements, together
 * with what a test needs to script it and to read what was asked of it. A fake reads the time through the
 * clock it is given, and reaches no network.
 */
export const fakeEdges = [
  { key: 'model-provider', stands_for: 'Both model providers, through the interface of 22 section 16.1' },
  { key: 'gmail', stands_for: 'Sending, threads, history, the push watch' },
  { key: 'sign-in-provider', stands_for: 'Google sign-in' },
  { key: 'github', stands_for: 'The App, repository files, traffic, stars, releases, pull requests' },
  { key: 'search-analytics', stands_for: 'Search Console, Analytics, replayed from recordings' },
  { key: 'stores', stands_for: 'App Store Connect, Google Play, the Chrome Web Store' },
  { key: 'social-networks', stands_for: 'X, Bluesky, Mastodon, LinkedIn, YouTube, dev.to' },
  { key: 'ai-engines', stands_for: 'The engines that are sampled' },
  { key: 'web-search', stands_for: 'The search adapter' },
  { key: 'test-site', stands_for: 'The open web of 26 section 9. Its pages are in packages/testing/site' },
  { key: 'runner', stands_for: "A runner on a customer's machine, over packages/browser-protocol" },
  { key: 'browser-broker', stands_for: 'The broker of the cloud browsers, over packages/browser-protocol' },
  { key: 'push', stands_for: "Expo's push service and web push" },
  { key: 'platform-mail', stands_for: "The platform's own mail service: sign-in links and notices" },
  { key: 'nimerpay', stands_for: 'The payment provider: its pages, renewals, refunds and signed events' },
  { key: 'heartbeat-checker', stands_for: 'The outside checker that the worker reports to (25 section 9)' },
  { key: 'webhook-address', stands_for: "The address that an organization's webhook sends to" },
  { key: 'files', stands_for: 'R2, as a local store with the same interface' },
  { key: 'mcp-client', stands_for: 'A coding agent: signs in with OAuth, lists tools, calls them, waits' },
  {
    key: 'trial-machine',
    stands_for: 'The clean container that a coding agent tries a product in (10 section 5.6)',
  },
] as const satisfies readonly { key: string; stands_for: string }[];

export const fakeEdgeSchema = z.enum(fakeEdges.map((edge) => edge.key));
export type FakeEdge = z.infer<typeof fakeEdgeSchema>;
