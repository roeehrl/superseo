/**
 * Pictures and previews of an App Store page: each file goes into the asset library, Apple reads it, and then the
 * rows of the page are set. Chapter 11 sections 5.1 and 5.3.
 */
import type { FileStore } from '@superseo/api-contract/ports';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import type { Sending } from '../sending/index.ts';
import { bytesOf, cannot, openFile, type Picture } from './shared.ts';

const provider = 'app_store_connect';
/** A larger file goes in parts, so that it is never whole in the memory of the worker. */
const wholeMost = 32 * 1024 * 1024;
const readAgainMs = 60_000;

const span = z.array(z.number());
const spec = z.object({ id: z.string(), width: span, height: span });
const specsSchema = z.object({
  images: z.array(spec),
  videos: z.array(spec),
  groups: z.array(
    z.object({
      type: z.string(),
      group: z.string().nullable(),
      platform: z.string().nullable(),
      specs: z.array(z.string()),
    }),
  ),
});
type Specs = z.output<typeof specsSchema>;

const isVideo = ({ kind }: Picture): boolean => kind === 'preview_video';
const kindOf = (picture: Picture) => (isVideo(picture) ? ('video' as const) : ('image' as const));
const typeOf = (picture: Picture) => (isVideo(picture) ? 'APP_PREVIEW' : 'APP_SCREENSHOT');
const eventTypeOf = (picture: Picture, index: number): 'EVENT_CARD_ASSET' | 'EVENT_DETAILS_PAGE_ASSET' => {
  const hint = (picture.store_size ?? '').toLowerCase();
  if (/\bdetails?\b/.test(hint)) return 'EVENT_DETAILS_PAGE_ASSET';
  if (/\bcard\b/.test(hint)) return 'EVENT_CARD_ASSET';
  return index === 0 ? 'EVENT_CARD_ASSET' : 'EVENT_DETAILS_PAGE_ASSET';
};

/** The kind of screen that takes a picture of this size. */
function groupOf(
  { images, videos, groups }: Specs,
  picture: Picture,
  wantedType: string = typeOf(picture),
  allowNull = false,
): string | null {
  const { width, height, name } = picture;
  const holds = ([least = 0, most = 0]: readonly number[], size: number) => size >= least && size <= most;
  const fits = (isVideo(picture) ? videos : images).filter(
    (one) => width !== null && height !== null && holds(one.width, width) && holds(one.height, height),
  );
  const found = groups.find(
    ({ type, group, platform, specs }) =>
      type === wantedType &&
      group !== null &&
      (platform === null || platform === 'IOS') &&
      fits.some(({ id }) => specs.includes(id)),
  );
  if (found?.group != null) return found.group;
  if (allowNull) return null;
  throw cannot(
    provider,
    `The App Store takes no picture of the size of ${name} (${width ?? '?'} by ${height ?? '?'})`,
  );
}

/** The bytes of a file in the pieces that Apple asked for, which follow each other. */
async function* piecesOf(
  body: AsyncIterable<Uint8Array>,
  parts: readonly { offset: number; length: number }[],
) {
  const inOrder = [...parts].sort((a, b) => a.offset - b.offset);
  let held = Buffer.alloc(0);
  let start = 0;
  let next = inOrder.shift();
  for await (const piece of body) {
    held = Buffer.concat([held, piece]);
    while (next !== undefined && start + held.length >= next.offset + next.length) {
      const from = next.offset - start;
      yield { offset: next.offset, content: held.subarray(from, from + next.length) };
      held = held.subarray(from + next.length);
      start = next.offset + next.length;
      next = inOrder.shift();
    }
  }
}

const fileNameOf = ({ asset_id, file }: Picture): string => {
  const ending = /\.[A-Za-z0-9]{2,4}$/.exec(file?.name ?? '')?.[0];
  const usual = { 'image/png': '.png', 'image/jpeg': '.jpg', 'video/mp4': '.mp4', 'video/quicktime': '.mov' };
  return `${asset_id}${ending ?? usual[file?.content_type as keyof typeof usual] ?? '.png'}`;
};

async function upload(
  { write }: Sending,
  files: FileStore,
  given: { readonly connection_id: string; readonly app_id: string; readonly picture: Picture },
): Promise<string> {
  const { connection_id, app_id, picture } = given;
  const { asset_id: own, file } = picture;
  const about = { app_id, kind: kindOf(picture), use: 'listing', file_name: fileNameOf(picture) };
  if (file === null) throw cannot(provider, `The file of ${picture.name || 'a picture'} is not there`);
  if (file.size_bytes <= wholeMost) {
    const content = (await bytesOf(files, picture, provider)).toString('base64');
    const made = await write(
      { connection_id, method: 'upload_asset', args: { ...about, content } },
      `asset:${own}`,
    );
    return z.object({ asset_id: z.string() }).parse(made).asset_id;
  }
  const { asset_id, parts } = z
    .object({ asset_id: z.string(), parts: z.array(z.object({ offset: z.int(), length: z.int() })) })
    .parse(
      await write(
        { connection_id, method: 'reserve_asset', args: { ...about, file_bytes: file.size_bytes } },
        `asset:${own}`,
      ),
    );
  const kind = about.kind;
  const { body } = await openFile(files, picture, provider);
  for await (const { offset, content } of piecesOf(body, parts)) {
    await write(
      {
        connection_id,
        method: 'upload_asset_part',
        args: { asset_id, kind, offset, content: content.toString('base64') },
      },
      `asset:${own}:${offset}`,
    );
  }
  await write({ connection_id, method: 'finish_asset', args: { asset_id, kind } }, `asset:${own}:end`);
  return asset_id;
}

export interface PagePictures {
  readonly connection_id: string;
  readonly app_id: string;
  readonly place: 'experiment' | 'version' | 'custom_page' | 'event';
  readonly localization_id: string;
  readonly pictures: readonly Picture[];
}

/**
 * Sets the rows of a page. A `Later`: Apple is still reading a file. Every step has a key of its own, so the job
 * goes on where it stopped.
 */
export async function setPictures(
  ctx: JobContext,
  sending: Sending,
  page: PagePictures,
): Promise<Later | null> {
  const { connection_id, app_id, place, localization_id, pictures } = page;
  if (pictures.length === 0) return null;
  const { org_id } = sending.row;
  const ask = async (method: string, args: unknown) =>
    (await ctx.ports.connectors.host.read(org_id, { provider, connection_id, method, args, keep_raw: false }))
      .answer;
  const specs = specsSchema.parse(await ask('asset_specs', {}));
  const rows = new Map<string, { type: string; group: string | null; kind: string; asset_ids: string[] }>();
  const placed: { id: string; kind: string; name: string }[] = [];
  // The sizes are looked at before the first file goes up.
  const isEvent = place === 'event';
  const grouped = pictures.map((picture, index) => {
    const type = isEvent ? eventTypeOf(picture, index) : typeOf(picture);
    return { picture, type, group: groupOf(specs, picture, type, isEvent) };
  });
  for (const { picture, type, group } of grouped) {
    const id = await upload(sending, ctx.ports.files, { connection_id, app_id, picture });
    const row = rows.get(`${type}:${group ?? ''}`) ?? {
      type,
      group,
      kind: kindOf(picture),
      asset_ids: [],
    };
    row.asset_ids.push(id);
    rows.set(`${type}:${group ?? ''}`, row);
    placed.push({ id, kind: row.kind, name: picture.name });
  }
  for (const { id, kind, name } of placed) {
    const { is_ready, state, problems } = z
      .object({ is_ready: z.boolean(), state: z.string(), problems: z.unknown() })
      .parse(await ask('asset', { asset_id: id, kind }));
    if (is_ready) continue;
    if (['FAILED', 'REJECTED', 'ARCHIVED'].includes(state)) {
      ctx.log.warn({ org_id, asset: id, state, problems }, 'Apple refused a picture');
      throw cannot(provider, `Apple refused the file of ${name || 'a picture'} (${state.toLowerCase()})`);
    }
    return later(new Date(ctx.clock.now().getTime() + readAgainMs), 'Apple is still reading the pictures');
  }
  for (const { type, group, kind, asset_ids } of rows.values()) {
    await sending.write(
      {
        connection_id,
        method: 'place_assets',
        args: { place, localization_id, kind, type, group, asset_ids },
      },
      `place:${type}:${group ?? 'default'}`,
    );
  }
  return null;
}
