/** Which backups the bucket has, the newest first. The file store of the platform has no list, and needs none. */
import { createRequire } from 'node:module';
import type { R2Credentials } from '../../services/api/src/files/r2.ts';
import { folder, isBackupName } from './manifest.ts';

/** The part of `@aws-sdk/client-s3` that is used here. The package belongs to services/api. */
interface S3 {
  readonly S3Client: new (options: object) => { send(command: object): Promise<Page>; destroy(): void };
  readonly ListObjectsV2Command: new (input: object) => object;
}
interface Page {
  readonly Contents?: readonly { readonly Key?: string }[];
  readonly NextContinuationToken?: string;
}
const { S3Client, ListObjectsV2Command } = createRequire(
  new URL('../../services/api/package.json', import.meta.url),
)('@aws-sdk/client-s3') as S3;

export async function listBackups(at: {
  readonly account: string;
  readonly bucket: string;
  readonly credentials: R2Credentials;
}): Promise<string[]> {
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${at.account}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: at.credentials,
  });
  try {
    const keys: string[] = [];
    let ContinuationToken: string | undefined;
    do {
      const page = await client.send(
        new ListObjectsV2Command({ Bucket: at.bucket, Prefix: folder, ContinuationToken }),
      );
      for (const { Key } of page.Contents ?? []) if (Key !== undefined) keys.push(Key.slice(folder.length));
      ContinuationToken = page.NextContinuationToken;
    } while (ContinuationToken !== undefined);
    const has = new Set(keys);
    // One whose manifest is missing was never finished.
    return keys
      .filter((key) => isBackupName(key) && has.has(key.replace(/\.dump\.age$/, '.json')))
      .sort()
      .reverse();
  } finally {
    client.destroy();
  }
}
