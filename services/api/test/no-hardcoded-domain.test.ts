/**
 * Ensures the platform's own domain (codonic.dev) is never hardcoded in runtime code, config, or infra scripts.
 * Origins must be derived from BASE_DOMAIN (or explicit *_ORIGIN overrides) so moving domains requires only
 * configuration and external-service updates (see infra/runbooks/changing-domains.md).
 */
import { describe, expect, it } from 'vitest';
import { findHardcodedDomainViolations } from '../../../scripts/check-domains.ts';

describe('no hardcoded production domain', () => {
  it('forbids codonic.dev outside samples, tests, docs, external NimerPay hosts, and native package ID', () => {
    expect(findHardcodedDomainViolations()).toEqual([]);
  });
});
