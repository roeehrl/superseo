/** The organizations of the caller, and the one they work in. Chapter 20 section 3, chapter 24 section 5. */
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/org';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { checkTimeZone, knownTimeZone, showOrganization } from '../../../domain/org_data/organization.ts';
import { readCursor, toPage } from '../../../page.ts';

interface Mine {
  readonly org_id: string;
  readonly name: string;
  readonly membership_id: string | null;
  readonly role: MainRole | null;
}

/** The list is ordered by name, so that its cursor holds the name and the id of the last row. */
const placeSchema = z.tuple([z.string(), z.uuid()]);
type Place = z.infer<typeof placeSchema>;
/** The moment that the cursor of a list by time has says nothing here. */
const noMoment = new Date(0);

function readPlace(cursor: string | undefined): Place | undefined {
  const at = readCursor(cursor);
  if (at === undefined) return undefined;
  try {
    return placeSchema.parse(JSON.parse(at[1]));
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
}

/**
 * By name, after the place of the last row, whether that one is still there or not. A login works in one
 * organization, so an agent is told of that one alone (D41).
 */
async function mine(ctx: ReadContext, after: Place | undefined): Promise<Mine[]> {
  const { caller } = ctx;
  if (caller.kind !== 'person' && caller.kind !== 'person_agent') {
    const { id, name } = await ctx.trx
      .selectFrom('organizations')
      .select(['id', 'name'])
      .where('id', '=', ctx.orgId)
      .executeTakeFirstOrThrow();
    return after === undefined ? [{ org_id: id, name, membership_id: null, role: null }] : [];
  }
  const only = caller.kind === 'person' ? null : caller.orgId;
  // The order is the database's, so it compares the names too.
  const { rows } = await sql<Mine>`
    select org_id, org_name as name, membership_id, role from app.organizations_of_caller()
    where (${only}::uuid is null or org_id = ${only}::uuid)
      and (${after?.[1] ?? null}::uuid is null
        or (org_name, org_id) > (${after?.[0] ?? null}::text, ${after?.[1] ?? null}::uuid))
    order by org_name, org_id`.execute(ctx.trx);
  return rows;
}

export const aboutRoutes = mainPart(contracts, {
  'org.list': {
    async run(ctx, input) {
      return toPage(
        await mine(ctx, readPlace(input.cursor)),
        input.limit,
        ({ name, org_id }) => [noMoment, JSON.stringify([name, org_id])],
        (row) => ({ ...row, is_current: row.org_id === ctx.caller.orgId }),
      );
    },
  },

  'org.get': { run: (ctx) => showOrganization(ctx) },

  'org.create': {
    async run(ctx, { name, time_zone: asked, default_language }) {
      const { caller, trx } = ctx;
      if (caller.kind !== 'person' && caller.kind !== 'person_agent') {
        throw refuse.never({ text: 'A person makes an organization, and is its owner.', screen: 'Products' });
      }
      const person = await trx
        .selectFrom('identities')
        .select('time_zone')
        .where('id', '=', caller.identityId)
        .executeTakeFirstOrThrow();
      const time_zone =
        asked === undefined
          ? ((await knownTimeZone(trx, person.time_zone ?? 'UTC')) ?? 'UTC')
          : await checkTimeZone(trx, asked);
      const org_id = ctx.ids.next();
      const membership_id = ctx.ids.next();
      await sql`select app.create_organization(${org_id}::uuid, ${membership_id}::uuid, ${name}::text,
        ${time_zone}::text, ${default_language}::text)`.execute(trx);
      // The log is that of the organization the person came from, whose people are told no name of another.
      ctx.record({ kind: 'organization', id: org_id });
      if (caller.orgId === null) {
        // They came from none, so app.create_organization wrote the event as the first of the new one. The
        // pipeline has no organization to write one for.
        ctx.unchanged();
        await ctx.enqueue({
          kind: 'event.dispatch',
          payload: { org_id },
          key: `event.dispatch:${org_id}`,
        });
      }
      return {
        org_id,
        name,
        time_zone,
        default_language,
        membership_id,
        role: 'owner' as const,
        needs_new_login: caller.kind === 'person_agent',
      };
    },
  },

  'org.update': {
    async run(ctx, input) {
      const asked = input.time_zone === undefined ? undefined : await checkTimeZone(ctx.trx, input.time_zone);
      const before = await ctx.trx
        .selectFrom('organizations')
        .select(['name', 'time_zone', 'default_language', 'other_languages'])
        .where('id', '=', ctx.orgId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const { name = before.name, default_language = before.default_language } = input;
      const time_zone = asked ?? before.time_zone;
      const after = { name, time_zone, default_language };
      const changed = (['name', 'time_zone', 'default_language'] as const).filter(
        (field) => before[field] !== after[field],
      );
      ctx.record({ kind: 'organization', id: ctx.orgId, name });
      if (changed.length === 0) ctx.unchanged();
      else {
        // The default is not one of the others too. The old default stays a language of the organization.
        const other_languages =
          default_language === before.default_language
            ? before.other_languages
            : [...new Set([...before.other_languages, before.default_language])].filter(
                (language) => language !== default_language,
              );
        await ctx.trx
          .updateTable('organizations')
          .set({ ...after, other_languages })
          .where('id', '=', ctx.orgId)
          .execute();
        ctx.audit({
          details: Object.fromEntries(
            changed.map((field) => [field, { before: before[field], after: after[field] }]),
          ),
        });
      }
      return showOrganization(ctx);
    },
  },
});
