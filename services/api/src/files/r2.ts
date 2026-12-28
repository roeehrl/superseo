/** Cloudflare R2 through its S3 interface. Chapter 00 section 2, chapter 24 section 2. */
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Clock } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { contentDisposition, type ManagedFileStore, organizationPrefix } from './store.ts';

/** The content of `R2_KEY_FILE`: an R2 access key, as the two values that R2 shows when it is made. */
const keyFile = z.strictObject({ access_key_id: z.string().min(1), secret_access_key: z.string().min(1) });

export interface R2Credentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

export function parseR2Key(text: string): R2Credentials {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  const parsed = keyFile.safeParse(value);
  // The text is a secret: nothing of it goes into the message.
  if (!parsed.success) {
    throw new Error('R2_KEY_FILE holds no JSON object with access_key_id and secret_access_key');
  }
  return { accessKeyId: parsed.data.access_key_id, secretAccessKey: parsed.data.secret_access_key };
}

export interface R2Options {
  readonly account: string;
  readonly bucket: string;
  /** Read when the first call needs them. */
  readonly credentials: () => R2Credentials;
  readonly clock: Pick<Clock, 'now'>;
  /** For a test: another S3 server, or a handler that answers in place of the network. */
  readonly endpoint?: string;
  readonly requestHandler?: S3ClientConfig['requestHandler'];
}

/** The query parameter of a download address that says for whom it was made. */
export const callerParameter = 'x-superseo-caller';

const isMissing = (error: unknown): boolean => {
  const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return name === 'NoSuchKey' || name === 'NotFound' || $metadata?.httpStatusCode === 404;
};

export function createR2Store(options: R2Options): ManagedFileStore {
  const { bucket: Bucket, clock } = options;
  const client = new S3Client({
    region: 'auto',
    endpoint: options.endpoint ?? `https://${options.account}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    // R2 takes a checksum where S3 demands one, and not the ones that the SDK would add by itself.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: async () => options.credentials(),
    ...(options.requestHandler === undefined ? {} : { requestHandler: options.requestHandler }),
  });

  const head: ManagedFileStore['head'] = async (key) => {
    try {
      const found = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
      return {
        key,
        content_type: found.ContentType ?? 'application/octet-stream',
        size_bytes: found.ContentLength ?? 0,
      };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  };

  const removeAll = async (keys: readonly string[]): Promise<number> => {
    if (keys.length === 0) return 0;
    const Objects = keys.map((Key) => ({ Key }));
    const answer = await client.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects, Quiet: true } }));
    const failed = answer.Errors?.[0];
    if (failed !== undefined) {
      throw new Error(`The file store did not remove a file: ${failed.Code ?? 'no reason'}`);
    }
    return keys.length;
  };

  return {
    head,

    async put({ key, body, content_type }) {
      if (body instanceof Uint8Array) {
        await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: content_type }));
        return { key, content_type, size_bytes: body.byteLength };
      }
      // The length of a stream is not known, so it goes in parts, and is counted on the way.
      let size = 0;
      async function* counted(source: AsyncIterable<Uint8Array>) {
        for await (const chunk of source) {
          size += chunk.byteLength;
          yield chunk;
        }
      }
      await new Upload({
        client,
        params: { Bucket, Key: key, Body: Readable.from(counted(body)), ContentType: content_type },
      }).done();
      return { key, content_type, size_bytes: size };
    },

    async get(key) {
      try {
        const found = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        if (found.Body === undefined) return null;
        return {
          key,
          content_type: found.ContentType ?? 'application/octet-stream',
          size_bytes: found.ContentLength ?? 0,
          body: found.Body as unknown as AsyncIterable<Uint8Array>,
        };
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },

    async removeArea(orgId, area, before) {
      const Prefix = `${organizationPrefix(orgId)}${area}/`;
      let removed = 0;
      let ContinuationToken: string | undefined;
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }));
        removed += await removeAll(
          (page.Contents ?? []).flatMap(({ Key, LastModified }) =>
            Key === undefined || LastModified === undefined || LastModified >= before ? [] : [Key],
          ),
        );
        ContinuationToken = page.IsTruncated === true ? page.NextContinuationToken : undefined;
      } while (ContinuationToken !== undefined);
      return removed;
    },

    async removeOrganization(orgId) {
      const Prefix = organizationPrefix(orgId);
      let removed = 0;
      // Each round lists what is left, so no cursor runs over what was just removed.
      for (;;) {
        const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix }));
        const gone = await removeAll(
          (page.Contents ?? []).flatMap(({ Key }) => (Key === undefined ? [] : [Key])),
        );
        if (gone === 0) return removed;
        removed += gone;
      }
    },

    async downloadLink(key, { name, lasts_seconds, caller }) {
      const command = new GetObjectCommand({
        Bucket,
        Key: key,
        ResponseContentDisposition: contentDisposition(name),
      });
      if (caller !== undefined) {
        command.middlewareStack.add(
          (next) => (args) => {
            const request = args.request as { query: Record<string, string> };
            request.query[callerParameter] = caller;
            return next(args);
          },
          { step: 'build', name: 'superseoCaller' },
        );
      }
      return getSignedUrl(client, command, { expiresIn: lasts_seconds, signingDate: clock.now() });
    },

    async uploadLink(key, { content_type, size_bytes, lasts_seconds }) {
      const command = new PutObjectCommand({
        Bucket,
        Key: key,
        ContentType: content_type,
        ContentLength: size_bytes,
      });
      // Both are part of the signature, so the address takes this type and this many bytes and no other.
      return getSignedUrl(client, command, {
        expiresIn: lasts_seconds,
        signingDate: clock.now(),
        signableHeaders: new Set(['content-type', 'content-length']),
      });
    },
  };
}
