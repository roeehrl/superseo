/**
 * The signed release of a runner (24 section 11, 25 section 6). Its owner signs it away from every server, and the
 * file goes unchanged from `infra/runner/sign.sh` over the platform to the machine:
 *
 *   superseo runner release file 1
 *   key <the id of the key>
 *   signature <in base64>
 *
 *   <the text that was signed, `signedReleaseText`>
 *
 * This program checks it, and the updater outside checks it again before it installs anything. The public keys come
 * with the release that runs: the one in use and the one that follows it.
 */
import { createPublicKey } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { releaseKeyIdSchema, signedReleaseText } from '@superseo/api-contract/ops/admin/release';
import {
  isSignedBy,
  type MachineAbout,
  type ReleaseOffer,
  type UpdateReason,
} from '@superseo/browser-protocol';

const head = 'superseo runner release file 1';
export const releaseFileName = 'runner.release';
/** The name that the image of this program has in a release. */
export const imageName = 'container';

const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,30})?$/;
const digestPattern = /^sha256:[0-9a-f]{64}$/;

export const releaseFile = (offer: ReleaseOffer): string =>
  `${head}\nkey ${offer.signing_key_id}\nsignature ${offer.signature}\n\n${signedReleaseText(offer)}\n`;

/** Null: it is not such a file, to the letter. */
export function readReleaseFile(text: string): ReleaseOffer | null {
  const lines = text.split('\n');
  const [, key = '', signature = '', , , version = '', ...rest] = lines;
  const images = Object.fromEntries(
    rest
      .filter((line) => line !== '')
      .map((line) => [line.split('=', 1)[0] ?? '', line.replace(/^[^=]*=/, '')]),
  );
  const offer: ReleaseOffer = {
    version,
    images,
    signature: signature.replace(/^signature /, ''),
    signing_key_id: key.replace(/^key /, ''),
  };
  return releaseFile(offer) === text ? offer : null;
}

/** Below zero: `a` is older. 1.2.0-rc.1 comes before 1.2.0. */
export function compareReleases(a: string, b: string): number {
  const parts = (version: string) => {
    const [numbers = '', ...suffix] = version.split('-');
    return { numbers: numbers.split('.').map(Number), suffix: suffix.join('-') };
  };
  const [left, right] = [parts(a), parts(b)];
  for (const place of [0, 1, 2]) {
    const difference = (left.numbers[place] ?? 0) - (right.numbers[place] ?? 0);
    if (difference !== 0) return difference;
  }
  if (left.suffix === right.suffix) return 0;
  if (left.suffix === '') return 1;
  if (right.suffix === '') return -1;
  return left.suffix.localeCompare(right.suffix, 'en', { numeric: true });
}

export type ReleaseKeys = ReadonlyMap<string, Uint8Array>;

/** `keys/<id>.pem` of the release that runs. A file that is no Ed25519 key is none. */
export function readReleaseKeysIn(folder: string): ReleaseKeys {
  const keys = new Map<string, Uint8Array>();
  let names: string[] = [];
  try {
    names = readdirSync(folder);
  } catch {
    // No key: nothing checks, and nothing is installed.
  }
  for (const name of names.filter((one) => one.endsWith('.pem'))) {
    try {
      const key = createPublicKey(readFileSync(join(folder, name)));
      if (key.asymmetricKeyType !== 'ed25519') continue;
      keys.set(name.slice(0, -4), key.export({ format: 'der', type: 'spki' }).subarray(-32));
    } catch {
      // The same.
    }
  }
  return keys;
}

export interface ReleaseProblem {
  /** What the platform is told. */
  readonly reason: UpdateReason;
  /** What the person at the machine reads. */
  readonly text: string;
}

/** What is wrong with the release. Null: it is what the owner of the keys signed. */
export function problemOfRelease(offer: ReleaseOffer, keys: ReleaseKeys): ReleaseProblem | null {
  const malformed = (text: string): ReleaseProblem => ({ reason: 'malformed', text });
  const { version, images, signature, signing_key_id } = offer;
  if (!versionPattern.test(version)) return malformed('Its version cannot be read');
  if (!digestPattern.test(images[imageName] ?? '')) {
    return malformed(`It names no image "${imageName}"`);
  }
  if (Object.entries(images).some(([name, digest]) => /[\s=]/.test(name) || !digestPattern.test(digest))) {
    return malformed('Its images cannot be read');
  }
  const key = releaseKeyIdSchema.safeParse(signing_key_id).success ? keys.get(signing_key_id) : undefined;
  if (key === undefined) {
    const text = `It is signed with a key that this machine does not know: ${signing_key_id}`;
    return { reason: 'unknown_key', text };
  }
  if (!isSignedBy(key, signedReleaseText({ version, images }), signature)) {
    return {
      reason: 'bad_signature',
      text: `Its signature does not check with the key ${signing_key_id}`,
    };
  }
  return null;
}

type OwnRelease = Pick<
  MachineAbout,
  'version' | 'release_digest' | 'release_key_id' | 'signature_ok' | 'installed_at'
>;

export class UnsignedReleaseError extends Error {
  constructor(why: string) {
    super(`This release is not started: ${why}`);
    this.name = 'UnsignedReleaseError';
  }
}

/**
 * What runs here, by its own check. It throws for a release that nobody signed, or whose signature is for another
 * one. Only `development`, which a person builds on their own machine, has no signature to look at.
 */
export function ownRelease(given: { folder: string; release: string; digest: string | null }): OwnRelease {
  const { folder, release, digest } = given;
  if (release === 'development') {
    return {
      version: '0.0.0',
      release_digest: digest,
      release_key_id: null,
      signature_ok: null,
      installed_at: null,
    };
  }
  const file = join(folder, releaseFileName);
  let text: string;
  let installedAt: Date;
  try {
    text = readFileSync(file, 'utf8');
    installedAt = statSync(file).mtime;
  } catch {
    throw new UnsignedReleaseError(`${file} cannot be read. The installer puts it there.`);
  }
  const offer = readReleaseFile(text);
  if (offer === null) throw new UnsignedReleaseError(`${file} is no signed release.`);
  const problem = problemOfRelease(offer, readReleaseKeysIn(join(folder, 'keys')));
  if (problem !== null) throw new UnsignedReleaseError(`${problem.text}.`);
  if (offer.version !== release) {
    throw new UnsignedReleaseError(`the signature is for ${offer.version}, and this is ${release}.`);
  }
  if (offer.images[imageName] !== digest) {
    throw new UnsignedReleaseError(
      `the signature is for another image than ${digest ?? 'the one that was started'}.`,
    );
  }
  return {
    version: release,
    release_digest: digest,
    release_key_id: offer.signing_key_id,
    signature_ok: true,
    installed_at: installedAt.toISOString(),
  };
}
