import { describe, expect, it } from 'vitest';
import { createHealth } from '../src/health.ts';

describe('provider health cooldown', () => {
  it('holds auth spend-limit cooldown beyond 60s and ignores stale bringBack timestamps', () => {
    let ms = Date.parse('2026-12-31T10:00:00.000Z');
    const health = createHealth({ now: () => new Date(ms) });
    const pair = { provider: 'anthropic', model: 'claude-sonnet-4-6' };

    const staleCheck = new Date(ms - 5_000);
    health.failed(pair, 'auth', 2 * 3_600_000);
    expect(health.isDown(pair)).toBe(true);

    // After 2 minutes, standard 60s cooldown would have expired, but spend-limit cooldown stays active.
    ms += 120_000;
    expect(health.isDown(pair)).toBe(true);

    // A stale check from before the failure must not clear the cooldown.
    health.bringBack('anthropic', staleCheck);
    expect(health.isDown(pair)).toBe(true);

    // A fresh check after the failure clears it immediately.
    health.bringBack('anthropic', new Date(ms));
    expect(health.isDown(pair)).toBe(false);
  });
});
