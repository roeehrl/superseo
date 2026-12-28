/** Downloads and images, on both servers. An image comes back as an image, and anything else as a link. */

import type { Server } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { type Image, ok, refusedWith, type ToolResult } from '../answers.ts';
import { dataOf, extrasOf } from '../compose.ts';
import { numberAt, textAt } from '../read.ts';
import { defineTool, sizeFields, type Tool, type ToolRun } from '../tool.ts';

/** What an MCP client takes in one image, before Base64. */
const mostImageBytes = 3 * 1024 * 1024;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const linkIn = (data: unknown) =>
  textAt(data, 'link', 'file.link', 'recording.link', 'frame.link', 'asset.link');
const typeIn = (data: unknown) =>
  textAt(data, 'content_type', 'file.content_type', 'frame.content_type', 'asset.content_type');
const bytesIn = (data: unknown) => textAt(data, 'base64', 'frame.base64', 'image.base64');

/** Loads the picture behind the platform's own link. Undefined: it is no picture, or a client could not take it. */
async function imageFrom(run: ToolRun, data: unknown): Promise<Image | undefined> {
  const type = typeIn(data);
  if (type !== undefined && !imageTypes.includes(type)) return undefined;
  const held = bytesIn(data);
  if (held !== undefined && type !== undefined) return { mimeType: type, data: held };
  const link = linkIn(data);
  const size = numberAt(data, 'size_bytes', 'file.size_bytes');
  if (type === undefined || link === undefined || (size !== undefined && size > mostImageBytes))
    return undefined;
  const loaded = await run.host.fetchFile(link, mostImageBytes).catch((error: unknown) => {
    run.signal.throwIfAborted();
    run.host.fault(error, run.tool);
    return null;
  });
  if (loaded === null || !imageTypes.includes(loaded.content_type)) return undefined;
  return { mimeType: loaded.content_type, data: Buffer.from(loaded.bytes).toString('base64') };
}

/** The bytes stand in the image beside the answer, and once is enough. */
function withoutBytes(data: unknown): unknown {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return data;
  return Object.fromEntries(
    Object.entries(data)
      .filter(([key]) => key !== 'base64')
      .map(([key, value]) => [key, withoutBytes(value)]),
  );
}

async function fileResult(run: ToolRun, answers: readonly Answer<unknown>[]): Promise<ToolResult> {
  const last = answers.at(-1);
  if (last === undefined) throw new Error('Nothing was read');
  if (last.status === 'refused') return { answer: last };
  const data = dataOf(last);
  const image = await imageFrom(run, data);
  const first = answers[0];
  return {
    answer: ok(
      {
        ...(answers.length > 1 && first !== undefined ? { asset: withoutBytes(dataOf(first)) } : {}),
        ...(answers.length > 1 ? { file: withoutBytes(data) } : (withoutBytes(data) as object)),
        ...(image === undefined && linkIn(data) !== undefined
          ? {
              text: 'The link gives the bytes to whoever holds it, for a few minutes. Download it now, and do not pass it on.',
            }
          : {}),
      },
      { ...extrasOf(answers), ...(first?.show === undefined ? {} : { show: first.show }) },
    ),
    ...(image === undefined ? {} : { images: [image] }),
  };
}

const exportOperations = ['metric.export', 'placement.export', 'sample.source_export'] as const;

const mainFields = {
  file_id: z
    .uuid()
    .optional()
    .describe('A file of the organization: an export, an upload, a capture or a trace.'),
  asset_id: z.uuid().optional().describe('An asset of a product, such as a screenshot for a store.'),
  session_id: z
    .uuid()
    .optional()
    .describe('A browser session: the picture of its page as it is now. Never while a person is in it.'),
  recording_id: z
    .uuid()
    .optional()
    .describe('The recording of a browser session. Reading one is written to the access log.'),
  export: z
    .strictObject({
      operation: z.enum(exportOperations).describe('The export operation to run.'),
      input: z
        .record(z.string(), z.unknown())
        .default({})
        .describe('The input of the export operation, by its schema.'),
    })
    .optional()
    .describe(
      'A rows file with no file_id, made by metric.export, placement.export or sample.source_export.',
    ),
};

export function fileTools(server: Server): readonly Tool[] {
  if (server === 'admin') {
    return [
      defineTool({
        name: 'file',
        title: 'Download a file',
        effect: 'read',
        outward: false,
        operations: [],
        description:
          "Returns the link to a file of the platform itself, such as an export of its audit log. The link alone opens nothing: it needs a sign-in. It never returns a customer's file.",
        input: z.strictObject({
          file_id: z.uuid().describe('The id that "audit.export" answered with.'),
          ...sizeFields,
        }),
        async run(run, { file_id }) {
          const found = (await run.host.platformFile?.(file_id)) ?? null;
          if (found === null) {
            return {
              answer: refusedWith({
                reason: 'not_found',
                field: 'file_id',
                next: {
                  text: 'The platform has no such file. A file of a customer is not open to the admin app.',
                },
              }),
            };
          }
          return {
            answer: ok({
              file_id,
              ...found,
              ...(found.link === null
                ? {}
                : {
                    text: 'The person opens the link while they are signed in to the admin app. A program sends the token of this login with it.',
                  }),
            }),
          };
        },
      }),
    ];
  }
  return [
    defineTool({
      name: 'file',
      title: 'Get a file or an image',
      effect: 'read',
      outward: false,
      operations: [
        'file.get',
        'asset.get',
        'browser.frame_get',
        'browser.recording_get',
        ...exportOperations,
      ],
      description:
        'Returns a file, an asset, the current picture of a browser session, a recording, or a rows export with no file_id. A picture comes back as an image. Anything else comes back as a short-lived link. Give exactly one of the five fields.',
      input: z.strictObject({ ...mainFields, ...sizeFields }),
      async run(run, { file_id, asset_id, session_id, recording_id, export: exportCall }) {
        const chosen = [file_id, asset_id, session_id, recording_id, exportCall].filter(
          (value) => value !== undefined,
        );
        if (chosen.length !== 1) {
          return {
            answer: refusedWith(
              refuse.invalid(
                'file_id',
                'Give exactly one of file_id, asset_id, session_id, recording_id and export.',
              ),
            ),
          };
        }
        if (exportCall !== undefined) {
          return fileResult(run, [await run.call(exportCall.operation, exportCall.input)]);
        }
        if (session_id !== undefined) {
          return fileResult(run, [await run.main('browser.frame_get', { session_id })]);
        }
        if (recording_id !== undefined) {
          return fileResult(run, [await run.main('browser.recording_get', { recording_id })]);
        }
        if (asset_id === undefined)
          return fileResult(run, [await run.main('file.get', { file_id: file_id ?? '' })]);
        const asset = await run.main('asset.get', { asset_id });
        const held = textAt(dataOf(asset), 'file_id', 'file.id', 'asset.file_id', 'asset.file.id');
        // An asset that was not captured yet, or a video that stands elsewhere, has no file.
        if (asset.status === 'refused' || held === undefined) return fileResult(run, [asset]);
        return fileResult(run, [asset, await run.main('file.get', { file_id: held })]);
      },
    }),
  ];
}
