/** Builds an export under the organization's own key in file storage. Chapter 19 section 24. */
import { z } from 'zod';
import { isPlatforms } from '../api.ts';
import { defineJob, GiveUpError } from '../define.ts';
import { buildExport, type ReadPage } from '../export/build.ts';
import { failFile, placeOf, storeFile } from '../export/file.ts';
import { readLevel } from '../export/level.ts';
import { holdsSchema, platformHoldsSchema } from '../export/records.ts';

export default defineJob({
  kind: 'data.export',
  // An export of the platform's own audit log has no organization (27 section 17).
  payload: z.object({ org_id: z.uuid().nullish(), file_id: z.uuid() }),
  async run(ctx, { org_id, file_id }) {
    const orgId = org_id ?? null;
    const inPlace = placeOf(ctx, orgId);
    const file = await inPlace(({ trx }) =>
      trx
        .selectFrom('files')
        .select(['id', 'r2_key', 'content_type', 'holds', 'state'])
        .where('id', '=', file_id)
        .where('org_id', 'is not distinct from', orgId)
        .where('kind', '=', 'export')
        .executeTakeFirst(),
    );
    if (file?.state !== 'preparing') return;
    const holds = (orgId === null ? platformHoldsSchema : holdsSchema).safeParse(file.holds);
    if (!holds.success) throw new GiveUpError('The export names records that cannot be exported');
    const read: ReadPage =
      orgId === null
        ? (work) => ctx.admin.transaction({ kind: 'job', app: 'admin' }, work, { readOnly: true })
        : (work) => ctx.app.transaction({ kind: 'job', app: 'app', orgId }, work, { readOnly: true });
    const shows = orgId === null ? () => true : await read((trx) => readLevel(trx, orgId));
    const about = { orgId, contentType: file.content_type, now: ctx.now, shows };
    const request = orgId === null ? { ...holds.data, only: isPlatforms } : holds.data;
    await storeFile(ctx, inPlace, file, await buildExport(read, request, about));
  },
  async gaveUp(ctx, { org_id, file_id }, error) {
    const reason =
      error instanceof GiveUpError ? error.message : 'The file could not be made. Start the export again';
    await failFile(ctx, placeOf(ctx, org_id ?? null), file_id, reason);
  },
});
