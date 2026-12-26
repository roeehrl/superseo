/** Rate limits, kept in Redis. Chapter 24 section 14. */

export interface RateLimit {
  /** Its name, which the refusal says. */
  readonly name: string;
  readonly amount: number;
  readonly per_ms: number;
  /** How many calls may come at once. `amount` when it is left out. */
  readonly burst?: number;
}

export type RateTaken = { readonly ok: true } | { readonly ok: false; readonly retry_at: Date };

export interface RatePort {
  /** Takes one from the limit of `who`, such as `login:<id>`. */
  take(limit: RateLimit, who: string): Promise<RateTaken>;
}
