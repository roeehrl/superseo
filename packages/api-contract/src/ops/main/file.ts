/** `file` of the main registry: Downloads and uploads */
import { z } from 'zod';
import { fileStateSchema } from '../../manifest/machines/file.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { shownOnce } from '../tags.ts';

/** How a READ gives its rows as a file: `csv` for a spreadsheet, `json` for a program. */
export const rowsFormatSchema = z.enum(['csv', 'json']);
export type RowsFormat = z.infer<typeof rowsFormatSchema>;

/**
 * The answer of a READ that returns its rows as a file: `metric.export`, `placement.export` and
 * `sample.source_export`. Its fields have the names that `file.get` gives them, so `superseo_file` and the
 * page read both alike. It is made for this one answer, and is not listed with the files that are kept.
 */
export const rowsFileSchema = z.strictObject({
  name: z.string(),
  content_type: z.string(),
  size_bytes: z.int(),
  row_count: z.int(),
  /** Gives the bytes to whoever holds it, until `link_expires_at`. */
  link: z.url(),
  link_expires_at: timestampSchema,
});
export type RowsFile = z.infer<typeof rowsFileSchema>;

export const fileKindSchema = z.enum(['export', 'upload', 'capture', 'trace']);

/** The fields of a file that every answer about one has: `file.list`, `file.get` and `org.export_list`. */
export const fileFields = {
  file_id: idSchema,
  name: z.string(),
  state: fileStateSchema,
  content_type: z.string(),
  size_bytes: z.int().nullable(),
  product_id: idSchema.nullable(),
  /** What an export holds, as it was asked for: the kinds of record, the window, the product. */
  holds: z.record(z.string(), z.unknown()).nullable(),
  /** A member, a member's agent or an agent of the platform. Null: a job of the platform. */
  made_by: actorSchema.nullable(),
  /** The run that made it. */
  run_id: idSchema.nullable(),
  /** The repeating export that made it. */
  schedule: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  created_at: timestampSchema,
  ready_at: timestampSchema.nullable(),
  /** Null: it stays as long as an asset uses it. */
  expires_at: timestampSchema.nullable(),
  failed_reason: z.string().nullable(),
};

const fileItemSchema = z.strictObject({ ...fileFields, kind: fileKindSchema });

const oneFileSchema = z.strictObject({
  ...fileFields,
  kind: z.enum([...fileKindSchema.options, 'recording']),
  /** Null while the file is not ready. */
  link: z.url().nullable(),
  link_expires_at: timestampSchema.nullable(),
});

export default mainContracts('file', {
  'file.list': operation({
    input: z.strictObject({
      ...pageFields,
      kind: fileKindSchema.optional(),
      state: fileStateSchema.exclude(['deleted']).optional(),
      product_id: idSchema.optional(),
    }),
    output: pageOf(fileItemSchema),
  }),
  'file.get': operation({
    input: z.strictObject({ file_id: idSchema }),
    output: oneFileSchema,
  }),
  'file.upload_start': operation({
    input: z.strictObject({
      /** Its name, without a folder. */
      name: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .regex(/^[^/\\\p{Cc}]+$/u, { error: 'The name of one file, without a folder' }),
      content_type: z.string().max(100),
      /** The address takes exactly this many bytes. */
      size_bytes: z.int().min(1),
      product_id: idSchema.optional(),
      /**
       * The file of an earlier call whose bytes have not arrived. It gets a new address, for the same name, type and size:
       * a repeated call answers the file and never its address again.
       */
      file_id: idSchema.optional(),
    }),
    output: z.strictObject({
      file_id: idSchema,
      /**
       * PUT the bytes here, with these headers, until `expires_at`. Whoever has the address can write the file until then,
       * so it is told once and stored nowhere.
       */
      upload_url: shownOnce(z.url()),
      upload_headers: z.record(z.string(), z.string()),
      /** The most that a file of this type may have. */
      max_bytes: z.int(),
      expires_at: timestampSchema,
    }),
  }),
  'file.delete': operation({
    input: z.strictObject({ file_id: idSchema }),
    output: z.strictObject({ file_id: idSchema, name: z.string(), deleted_at: timestampSchema }),
  }),
});
