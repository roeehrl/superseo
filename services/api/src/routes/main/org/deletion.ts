/** Asking to delete a class of data, or the organization. An owner approves both. Chapter 19 section 24, D33. */
import contracts, {
  dataDeletionSchema,
  organizationDeletionSchema,
} from '@superseo/api-contract/ops/main/org';
import { mainPart, person } from '../../../declare.ts';
import {
  checkNothingRuns,
  dataDeletionOf,
  organizationDeletionOf,
  queueDeletion,
} from '../../../domain/org_data/deletion.ts';

export const deletionRoutes = mainPart(contracts, {
  'org.data_delete': person({
    payload: dataDeletionSchema,
    async request(ctx, { data_class, note }) {
      const payload = await dataDeletionOf(ctx, data_class);
      return {
        payload,
        product_id: null,
        record: { kind: 'organization', id: ctx.orgId },
        standing_kind: null,
        note: note ?? null,
      };
    },
    async run(ctx, { approval_id, payload }) {
      await checkNothingRuns(ctx, payload.data_class);
      await queueDeletion(ctx, { id: ctx.orgId, name: payload.organization }, approval_id);
      ctx.audit({ details: { data_class: payload.data_class, counts: payload.counts } });
      return { state: 'deleting' as const, ...payload };
    },
  }),

  'org.delete': person({
    payload: organizationDeletionSchema,
    async request(ctx, { note }) {
      return {
        payload: await organizationDeletionOf(ctx),
        product_id: null,
        record: { kind: 'organization', id: ctx.orgId },
        standing_kind: null,
        note: note ?? null,
      };
    },
    async run(ctx, { approval_id, payload }) {
      await queueDeletion(ctx, { id: ctx.orgId, name: payload.organization }, approval_id);
      ctx.audit({ details: { counts: payload.counts } });
      return { state: 'deleting' as const, ...payload };
    },
  }),
});
