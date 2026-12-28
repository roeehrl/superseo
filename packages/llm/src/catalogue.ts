/**
 * The models the platform starts with, by provider and tier, and what they cost. The seed writes them to
 * `models` and `prices`, and the admin app changes them there. An adapter falls back on this list for a
 * request that does not say what its model can do.
 *
 * Read on 26 December 2026 from the providers' own model and price pages. A price is in dollars for a
 * million tokens.
 */
import type { Effort, ModelInfo } from './provider.ts';

/** `model_calls` counts these apart, and `prices` has a row for each. */
export type TokenKind = 'input' | 'output' | 'cache_read' | 'cache_write' | 'reasoning';

export interface CataloguePrice {
  isBatch: boolean;
  /** The size step: it holds for a prompt of at least this many tokens. */
  fromInputTokens: number;
  dollars: Partial<Record<TokenKind, number>>;
}

export interface CatalogueModel extends ModelInfo {
  prices: readonly CataloguePrice[];
}

export interface CatalogueProvider {
  key: string;
  name: string;
  models: readonly CatalogueModel[];
}

const effortLevels: readonly Effort[] = ['low', 'medium', 'high'];

interface Rates {
  input: number;
  output: number;
  cacheRead: number;
  /** Left out where the provider caches by itself and asks nothing for keeping it. */
  cacheWrite?: number;
}

/** A provider's price for a call and for the same call in a batch, which both providers sell at half. */
function rates(from: number, { input, output, cacheRead, cacheWrite = input }: Rates): CataloguePrice[] {
  const price = (share: number) => ({
    input: input * share,
    output: output * share,
    cache_read: cacheRead * share,
    cache_write: cacheWrite * share,
    reasoning: output * share,
  });
  return [
    { isBatch: false, fromInputTokens: from, dollars: price(1) },
    { isBatch: true, fromInputTokens: from, dollars: price(0.5) },
  ];
}

const claude = {
  tools: true,
  strictTools: true,
  structuredOutput: true,
  images: true,
  promptCache: true,
  contextTokens: 1_000_000,
  maxOutputTokens: 128_000,
  effortLevels,
  embeddings: false,
  batch: true,
} as const;

const gemini = { ...claude, contextTokens: 1_048_576, maxOutputTokens: 65_536 } as const;

export const catalogue: readonly CatalogueProvider[] = [
  {
    key: 'anthropic',
    name: 'Anthropic',
    models: [
      {
        id: 'claude-opus-5-6',
        tier: 'most_capable',
        capabilities: claude,
        prices: rates(0, { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }),
      },
      {
        id: 'claude-sonnet-5-6',
        tier: 'balanced',
        capabilities: claude,
        prices: rates(0, { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }),
      },
      {
        id: 'claude-haiku-5-5',
        tier: 'fast',
        capabilities: claude,
        prices: [
          ...rates(0, { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 }),
          // Above 100,000 tokens of prompt.
          ...rates(100_001, { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 }),
        ],
      },
    ],
  },
  {
    key: 'gemini',
    name: 'Google Gemini',
    models: [
      {
        id: 'gemini-4-carbon',
        tier: 'most_capable',
        capabilities: gemini,
        prices: rates(0, { input: 4, output: 20, cacheRead: 0.2 }),
      },
      {
        id: 'gemini-helium',
        tier: 'balanced',
        capabilities: gemini,
        prices: rates(0, { input: 1.5, output: 7.5, cacheRead: 0.075 }),
      },
      {
        id: 'gemini-3.5-flash-lite',
        tier: 'fast',
        capabilities: gemini,
        prices: rates(0, { input: 0.3, output: 2.5, cacheRead: 0.03 }),
      },
      {
        id: 'gemini-embedding-2',
        tier: 'embedding',
        capabilities: {
          tools: false,
          strictTools: false,
          structuredOutput: false,
          images: false,
          promptCache: false,
          contextTokens: 8192,
          maxOutputTokens: 0,
          effortLevels: [],
          embeddings: true,
          batch: true,
        },
        prices: [
          { isBatch: false, fromInputTokens: 0, dollars: { input: 0.2 } },
          { isBatch: true, fromInputTokens: 0, dollars: { input: 0.1 } },
        ],
      },
    ],
  },
];

export function catalogueModels(provider: string): readonly CatalogueModel[] {
  return catalogue.find((entry) => entry.key === provider)?.models ?? [];
}
