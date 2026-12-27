/** What the tests of the runner share: the folders of a machine, a time that goes on, and releases signed by a key. */
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signedReleaseText } from '@superseo/api-contract/ops/admin/release';
import { type Clock, systemClock } from '@superseo/api-contract/primitives';
import type { ReleaseOffer } from '@superseo/browser-protocol';

export const digestOf = (character: string) => `sha256:${character.repeat(64)}`;

/** A key of the owner, and what it signs. */
export function createSigner(id: string) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    id,
    pem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
    base64: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'),
    raw: new Uint8Array(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)),
    sign(version: string, digest: string): ReleaseOffer {
      const images = { container: digest };
      const signature = sign(null, Buffer.from(signedReleaseText({ version, images })), privateKey);
      return { version, images, signature: signature.toString('base64'), signing_key_id: id };
    },
  };
}
export type Signer = ReturnType<typeof createSigner>;

export function machineFolders(sites: readonly string[]) {
  const root = mkdtempSync(join(tmpdir(), 'runner-machine-'));
  const of = (name: string) => {
    const folder = join(root, name);
    mkdirSync(folder, { mode: 0o700 });
    return folder;
  };
  const folders = {
    keys: of('keys'),
    data: of('data'),
    config: of('config'),
    offers: of('offers'),
    results: of('results'),
    release: of('release'),
  };
  const setSites = (hosts: readonly string[]) =>
    writeFileSync(join(folders.config, 'sites.txt'), `# Mine\n${hosts.join('\n')}\n`);
  setSites(sites);
  return { root, folders, setSites };
}

/** The platform's clock goes on by itself, as it does for a machine that is not a test. */
export function letTimePass(clock: { advance(ms: number): unknown }) {
  const over = new AbortController();
  const step = 100;
  void (async () => {
    for (;;) {
      await systemClock.wait(step, over.signal);
      await clock.advance(step);
    }
  })().catch(() => {});
  return () => over.abort();
}

/** The time of the platform, which `behind` ms stand between, and waits that are real. */
export const machineClock = (platform: Pick<Clock, 'now'>, behind = 0): Clock => ({
  now: () => new Date(platform.now().getTime() - behind),
  wait: systemClock.wait,
});
