/** What a scene of the capture plan asks for: one file for each size and language. Chapter 11 section 5.5. */
import type { captureSizeSchema } from '@superseo/api-contract/ops/main/asset';
import type { z } from 'zod';

export type Size = z.output<typeof captureSizeSchema>;

/** One file that the plan asks for: a scene in one size and one language. */
export interface Wanted extends Size {
  readonly capture_script_id: string;
  readonly locale: string | null;
}

export interface OfPlan {
  readonly capture_script_id: string | null;
  readonly kind: string;
  readonly store?: string | null | undefined;
  readonly store_size?: string | null | undefined;
  readonly locale: string | null;
}

export const slotOf = ({ capture_script_id, kind, store, store_size, locale }: OfPlan): string =>
  JSON.stringify([
    capture_script_id,
    kind,
    store ?? null,
    store_size ?? null,
    locale?.toLowerCase().replaceAll('_', '-') ?? null,
  ]);

/** What one scene asks for. A repository script asks for its files too: a person uploads them. */
export const wantedOf = (id: string, sizes: readonly Size[], languages: readonly string[]): Wanted[] =>
  sizes.flatMap((size) =>
    (languages.length === 0 ? [null] : languages).map((locale) => ({
      ...size,
      capture_script_id: id,
      locale,
    })),
  );
