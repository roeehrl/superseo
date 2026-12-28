import contracts from '@superseo/api-contract/ops/main/file';
import { actorsOf } from '../../actors.ts';
import { mainRoutes } from '../../declare.ts';
import {
  deletable,
  listed,
  madeBy,
  productOfFile,
  scopedProduct,
  shown,
} from '../../domain/org_data/files.ts';
import { deleteFile, downloadAddress, fileFor, startUpload } from '../../files/index.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'file.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { kind, state, product_id = ctx.productId } = input;
      let query = listed(ctx).where(isAfter('files.created_at', 'files.id', readCursor(input.cursor)));
      if (kind !== undefined) query = query.where('files.kind', '=', kind);
      if (state !== undefined) query = query.where('files.state', '=', state);
      if (product_id !== null) query = query.where(productOfFile, '=', product_id);
      const rows = await query
        .orderBy('files.created_at', 'desc')
        .orderBy('files.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const named = await actorsOf(ctx, rows.map(madeBy));
      return toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => shown(row, named),
      );
    },
  },

  'file.get': {
    leaves_log: true,
    async run(ctx, { file_id }) {
      const file = await fileFor(ctx, file_id);
      const product_id = await scopedProduct(ctx, file);
      const address = await downloadAddress(ctx, file);
      const link = { link: address?.link ?? null, link_expires_at: address?.expires_at ?? null };
      if (file.source === 'recording') {
        return {
          file_id: file.id,
          name: file.name,
          kind: file.kind,
          state: file.state,
          content_type: file.content_type,
          size_bytes: file.size_bytes,
          product_id,
          holds: null,
          made_by: null,
          run_id: null,
          schedule: null,
          created_at: file.created_at,
          ready_at: null,
          expires_at: file.expires_at,
          failed_reason: null,
          ...link,
        };
      }
      const row = await listed(ctx).where('files.id', '=', file.id).executeTakeFirstOrThrow();
      const named = await actorsOf(ctx, [madeBy(row)]);
      return { ...shown(row, named), ...link };
    },
  },

  'file.upload_start': {
    run: (ctx, input) => startUpload(ctx, input),
  },

  'file.delete': {
    async would(ctx, { file_id }) {
      const file = await deletable(ctx, file_id);
      const size = file.size_bytes === null ? '' : `, ${Number(file.size_bytes)} bytes`;
      return { what: `Deletes the ${file.kind} "${file.name}"${size}. It cannot be brought back.` };
    },
    async run(ctx, { file_id }) {
      const { name } = await deletable(ctx, file_id);
      await deleteFile(ctx, file_id);
      return { file_id, name, deleted_at: ctx.now };
    },
  },
});
