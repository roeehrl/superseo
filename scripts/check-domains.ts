/**
 * Ensures the platform's own domain (codonic.dev) is never hardcoded in runtime code, config, or infra scripts.
 * Origins must be derived from BASE_DOMAIN (or explicit *_ORIGIN overrides) so moving domains requires only
 * configuration and external-service updates (see infra/runbooks/changing-domains.md).
 *
 *   node scripts/check-domains.ts
 */
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const scopes = ['apps', 'packages', 'services', 'infra', 'scripts', '.github', 'billing'] as const;
const forbidden = [/\bcodonic\.dev\b/i, /superseo\.codonic/i] as const;

const skippedDir = /(?:^|\/)(?:node_modules|dist|build|coverage|\.expo|\.git)(?:\/|$)/;

/**
 * Sample data, tests, fixtures, recordings, and operational docs that legitimately reference codonic.dev
 * (for example customer fixture emails or external NimerPay console URLs).
 */
function isAllowedFile(path: string): boolean {
  if (skippedDir.test(path)) return true;
  if (/\.(?:test|spec|fixture|recordings)\.[^/]+$/.test(path)) return true;
  if (/(?:^|\/)(?:test|e2e)\//.test(path)) return true;
  if (/(?:^|\/)samples\.ts$/.test(path)) return true;
  if (path.startsWith('packages/testing/')) return true;
  if (path === 'infra/FIRST-SETUP.md' || path === 'infra/rebuild.md') return true;
  if (path === 'scripts/check-domains.ts') return true;
  if (path.startsWith('infra/runbooks/')) return true;
  // External NimerPay billing catalogue pushed by .github/workflows/billing.yml (npay catalogue push).
  // Kept explicit and updated per infra/runbooks/changing-domains.md step 13.
  if (path === 'billing/catalogue.yaml') return true;
  return false;
}

/**
 * Exact line allowlist for external third-party hosts that share the codonic.dev apex but do NOT change
 * when SuperSEO's BASE_DOMAIN changes.
 *
 * Note: apps/app/app.config.ts uses `dev.codonic.superseo` as the permanent App Store / Play Console /
 * Firebase bundle/package ID; it does not match the forbidden patterns above and stays unchanged on domain moves.
 */
const allowedLines: Readonly<Record<string, readonly RegExp[]>> = {
  // NimerPay's external checkout hosts (the payment provider), not SuperSEO's own origins.
  'packages/connectors/src/providers/nimerpay/client.ts': [
    /^const redirectHosts = \['checkout\.codonic\.dev', 'sandbox\.checkout\.codonic\.dev', \.\.\.hosts\] as const;$/,
  ],
};

function isAllowedLine(path: string, line: string): boolean {
  return allowedLines[path]?.some((rule) => rule.test(line.trim())) ?? false;
}

function readUtf8IfText(path: string): string | null {
  try {
    const buffer = readFileSync(`${root}${path}`);
    if (buffer.includes(0)) return null;
    return buffer.toString('utf8');
  } catch {
    return null;
  }
}

export function findHardcodedDomainViolations(): string[] {
  const violations: string[] = [];

  for (const scope of scopes) {
    const files = globSync(`${scope}/**/*`, {
      cwd: root,
      exclude: (entry) => skippedDir.test(entry),
    }).sort();

    for (const path of files) {
      if (isAllowedFile(path)) continue;
      const text = readUtf8IfText(path);
      if (text === null) continue;

      const lines = text.split('\n');
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? '';
        if (!forbidden.some((pattern) => pattern.test(line))) continue;
        if (isAllowedLine(path, line)) continue;
        violations.push(`${path}:${index + 1}: ${line.trim()}`);
      }
    }
  }

  return violations;
}

if (import.meta.main) {
  const violations = findHardcodedDomainViolations();
  if (violations.length > 0) {
    process.stderr.write(`Hardcoded production domain:\n  ${violations.join('\n  ')}\n`);
    process.exitCode = 1;
  }
}
