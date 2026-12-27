import contracts from '@superseo/api-contract/ops/admin/abuse';
import { sql } from 'kysely';
import { adminPart } from '../../../declare.ts';
import { mailboxLabels } from '../../../domain/controls/health.ts';
import { scopeOf } from '../../../domain/controls/scope.ts';
import { staffNames } from '../../../domain/fleet/names.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

interface NoticeRow {
  readonly id: string;
  readonly provider: string;
  readonly kind: string;
  readonly noticed_on: string;
  readonly org_id: string | null;
  readonly org_name: string | null;
  readonly mailbox_id: string | null;
  readonly state: 'new' | 'read';
  readonly read_at: Date | null;
  readonly read_by: string | null;
  readonly place: Date;
}

export default adminPart(contracts, {
  'abuse.notice_list': {
    // The machine of a notice has one change, and this list makes it: a notice is read once a person saw it.
    leaves_log: true,
    async run(ctx, input) {
      const scope = scopeOf(ctx);
      const { rows } = await sql<NoticeRow>`
        select * from (
          select n.id, n.provider, n.kind, to_char(n.noticed_on, 'YYYY-MM-DD') as noticed_on, n.org_id,
            o.name as org_name, n.mailbox_id, n.state, n.read_at, n.read_by,
            n.noticed_on::timestamp at time zone 'UTC' as place
          from provider_notices n left join organizations o on o.id = n.org_id
          where (n.org_id is null or ${scope}::uuid[] is null or n.org_id = any (${scope}::uuid[]))
            and (${input.org_id ?? null}::uuid is null or n.org_id = ${input.org_id ?? null}::uuid)
            and (${input.state ?? null}::text is null or n.state = ${input.state ?? null})
            and (${input.provider ?? null}::text is null or n.provider = ${input.provider ?? null})
        ) as own
        where ${isAfter('own.place', 'own.id', readCursor(input.cursor))}
        order by own.place desc, own.id desc limit ${input.limit + 1}`.execute(ctx.trx);
      const shown = rows.slice(0, input.limit);
      const labels = await mailboxLabels(ctx, [
        ...new Set(shown.flatMap(({ org_id }) => (org_id === null ? [] : [org_id]))),
      ]);
      const staff = await staffNames(
        ctx,
        shown.map((row) => row.read_by),
      );
      const unseen = shown.filter(({ state }) => state === 'new').map(({ id }) => id);
      // An agent that lists them is nobody's reading.
      if (ctx.caller.kind === 'person' && unseen.length > 0) {
        await sql`select app.read_provider_notices(${unseen}::uuid[])`.execute(ctx.trx);
      }
      return toPage(
        rows,
        input.limit,
        ({ place, id }) => [place, id],
        ({ place: _place, mailbox_id, read_by, ...notice }) => ({
          ...notice,
          mailbox:
            mailbox_id === null ? null : { id: mailbox_id, label: labels.get(mailbox_id) ?? 'A mailbox' },
          read_by: read_by === null ? null : (staff.get(read_by) ?? null),
        }),
      );
    },
  },
});
