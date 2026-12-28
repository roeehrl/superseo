/** A certificate for the names of the test, made at each start. No browser but the test's own takes it. */
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Certificate {
  readonly key: string;
  readonly cert: string;
  /** What Chromium is told to trust: the hash of this one public key. */
  readonly fingerprint: string;
}

export function makeCertificate(names: readonly string[]): Certificate {
  const folder = mkdtempSync(join(tmpdir(), 'superseo-e2e-'));
  const at = (name: string) => join(folder, name);
  try {
    execFileSync(
      'openssl',
      [
        ...[
          'req',
          '-x509',
          '-newkey',
          'ec',
          '-pkeyopt',
          'ec_paramgen_curve:prime256v1',
          '-nodes',
          '-days',
          '2',
        ],
        ...['-subj', '/CN=superseo end-to-end test'],
        ...['-addext', `subjectAltName=${names.map((name) => `DNS:${name}`).join(',')}`],
        ...['-keyout', at('key'), '-out', at('cert')],
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    const cert = readFileSync(at('cert'), 'utf8');
    const key = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
    return {
      key: readFileSync(at('key'), 'utf8'),
      cert,
      fingerprint: createHash('sha256').update(key).digest('base64'),
    };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
