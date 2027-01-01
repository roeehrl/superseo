import { seenRepository } from '@superseo/api/sources';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import { asksOf } from '../github_jobs/reading.ts';
import { inspectList, inspectRepository, type Repository } from './github.ts';

export interface Work {
  kind: string;
  route: string | null;
  network: string | null;
  community: string | null;
  text_tier: string | null;
  note: string | null;
  draft: string | null;
  account_id: string | null;
}
export interface Product {
  site: string | null;
  name: string;
  line: string | null;
  restrictions: number;
  prompts: number;
  canWrite: boolean;
  admin: boolean;
}

export function prepare(work: Work, p: Product, repo: Repository | null): string {
  const parts: string[] = [];
  const own = repo?.repo;
  if (work.draft) parts.push(`Draft status: ${work.draft}.`);
  if (work.kind === 'oss.repo_settings' && own) {
    const topics =
      work.note
        ?.match(/\bTopics:\s*([a-zA-Z0-9, -]+)/i)?.[1]
        ?.split(',')
        .map((t) => t.trim().toLowerCase())
        .filter((t) => /^[a-z0-9][a-z0-9-]{0,49}$/.test(t)) ?? [];
    const additions = topics.filter((t) => !own.topics.includes(t));
    parts.push(
      `${own.topics.length} existing topics.`,
      additions.length ? `Suggested additions: ${additions.join(', ')}.` : 'No additional topics identified.',
      own.homepage ? 'Homepage set.' : p.site ? `Suggested homepage: ${p.site}` : 'Homepage missing.',
      own.social_preview.is_custom ? 'Custom preview set.' : 'No custom preview detected.',
    );
    if (p.line && p.line !== own.description) parts.push(`Suggested description: ${p.line}`);
    if (!p.admin) parts.push('GitHub administration write access is missing.');
  }
  if (work.route === 'pull_request' || work.kind === 'oss.repo_settings') {
    if (!repo) parts.push('No single connected public repository could be checked.');
    if (!p.canWrite) parts.push('Repository writes are disabled or unavailable.');
  }
  if (work.kind === 'oss.list_submission' && work.text_tier === 'draft_ok' && !work.account_id)
    parts.push('Connect a GitHub member account with an installed fork to submit an approved entry.');
  if (work.kind === 'oss.list_submission' || work.kind === 'answers.agent_directory_submission') {
    parts.push(repo?.summary ?? 'Public repository not verified.');
    if (work.network === 'mcp_registry' && repo)
      parts.push(
        'server.json: ' +
          repo.registry +
          '. Publishing requires a verified namespace and a distributable package or public endpoint.',
      );
    if (work.network === 'claude_connectors_directory' && repo)
      parts.push(
        'Plugin or local extension manifest: ' +
          repo.claude +
          '. Verify publisher access and the distribution format.',
      );
    if (work.kind === 'answers.agent_directory_submission' && !work.account_id)
      parts.push('No publisher account assigned.');
  }
  if (work.kind === 'answers.prompt_set_release')
    parts.push(`${p.prompts} pilot prompts found. Approval is separate from creating the prompts.`);
  if (work.kind === 'communities.venue_review' && work.network === null)
    parts.push(`${p.restrictions} proposed wording restrictions await review.`);
  if (work.kind === 'communities.venue_review' && work.network === 'own_site')
    parts.push(
      'Evidence must come from an authorized test environment. No measurement inferred from a task description.',
    );
  if (work.route === 'browser' && !work.account_id)
    parts.push('No account assigned. Check whether this form allows signed-out submissions.');
  if (work.route === 'api' && work.account_id)
    parts.push('Account assigned. Check release permissions before sending.');
  if (work.text_tier === 'brief_only') parts.push('Brief only. No submission text generated.');
  if (work.text_tier === 'assisted_draft')
    parts.push('An assisted draft requires a personal rewrite before publication.');
  if (
    (work.kind === 'communities.directory_submission' ||
      work.kind === 'answers.agent_directory_submission') &&
    work.text_tier === 'draft_ok'
  ) {
    if (p.line) parts.push(`Listing draft: ${p.name} — ${p.line}`);
    if (p.site) parts.push(p.site);
    if (own) parts.push(`https://github.com/${own.repository}`);
  }
  return parts.join(' ');
}

export async function prepareProduct(ctx: JobContext, orgId: string, productId: string) {
  const data = await ctx.inOrg(orgId, async ({ trx }) => {
    const product = await trx
      .selectFrom('products')
      .select(['name', 'state', 'paused'])
      .where('org_id', '=', orgId)
      .where('id', '=', productId)
      .executeTakeFirst();
    if (!product || product.paused || product.state === 'archived') return null;
    const paused = await trx
      .selectFrom('agents')
      .select('id')
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('kind', '=', 'supervisor')
      .where('paused', '=', true)
      .where('removed_at', 'is', null)
      .executeTakeFirst();
    if (paused) return null;
    const rows = await trx
      .selectFrom('tasks as t')
      .leftJoin('venues as v', 'v.id', 't.venue_id')
      .select([
        't.id',
        't.kind',
        't.route',
        't.account_id',
        't.text_tier',
        't.note',

        'v.network',
        'v.community',
        't.updated_at',
        't.prepared_at',
        't.repository_update',
        't.folder_measurement',
        (eb) =>
          eb
            .selectFrom('drafts as d')
            .select('d.state')
            .where('d.org_id', '=', orgId)
            .whereRef('d.task_id', '=', 't.id')
            .where('d.state', '!=', 'discarded')
            .orderBy('d.created_at', 'desc')
            .limit(1)
            .as('draft'),
      ])
      .where('t.org_id', '=', orgId)
      .where('t.product_id', '=', productId)
      .where('t.state', 'in', ['held', 'scheduled', 'preparing', 'needs_person'])
      .where((eb) =>
        eb.or([
          eb('t.prepared_at', 'is', null),
          eb('t.prepared_at', '<', new Date(ctx.now.getTime() - 86400000)),
        ]),
      )
      .orderBy('t.prepared_at', sql`asc nulls first`)
      .orderBy('t.id')
      .limit(50)
      .execute();
    if (!rows.length) return null;
    const sources = await trx
      .selectFrom('product_sources')
      .select(['kind', 'url', 'repository'])
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('removed_at', 'is', null)
      .execute();
    const repos = sources.filter((s) => s.kind === 'repository' && s.repository);
    const repository = repos.length === 1 ? repos[0]?.repository : null;
    const seen = repository ? await seenRepository(trx, orgId, repository) : null;
    const connection = seen
      ? await trx
          .selectFrom('connections')
          .select(['can_write', 'scopes'])
          .where('org_id', '=', orgId)
          .where('id', '=', seen.connection_id)
          .executeTakeFirst()
      : null;
    const profile = await trx
      .selectFrom('product_profile')
      .select('one_line')
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('state', '=', 'confirmed')
      .orderBy('version', 'desc')
      .executeTakeFirst();
    const restrictions = await trx
      .selectFrom('never_say')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('state', '=', 'proposed')
      .executeTakeFirstOrThrow();
    const prompts = await trx
      .selectFrom('prompts')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('state', '=', 'pilot')
      .executeTakeFirstOrThrow();
    const site = sources.find((s) => s.kind === 'site')?.url;
    return {
      rows,
      seen,
      product: {
        name: product.name,
        site: site?.split(/[?#]/)[0] ?? null,
        line: profile?.one_line ?? null,
        restrictions: Number(restrictions.n),
        prompts: Number(prompts.n),
        canWrite: connection?.can_write === true,
        admin: connection?.scopes.includes('administration:write') === true,
      },
    };
  });
  if (!data) return;
  const host = data.seen
    ? asksOf(ctx, orgId, { provider: 'github', connection_id: data.seen.connection_id })
    : null;
  let repo: Repository | null = null;
  let failed = false;
  if (host && data.seen) {
    try {
      repo = await inspectRepository(host, data.seen.repository);
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      failed = true;
      ctx.log.warn({ product_id: productId }, 'Repository preparation could not read GitHub');
    }
  }
  const cache = new Map<string, string>();
  for (const row of data.rows) {
    if (ctx.signal.aborted) throw ctx.signal.reason;
    let text = prepare(row, data.product, repo);
    if (row.folder_measurement && row.kind === 'communities.venue_review')
      text =
        'Owner-supplied test folder totals are available. Check the measurement scope before using them.';
    if (!text) text = 'No automatic preparation is available for this task.';
    if (
      failed &&
      (row.kind.startsWith('oss.') ||
        row.route === 'pull_request' ||
        row.kind === 'answers.agent_directory_submission')
    )
      text += ' GitHub check unavailable.';
    if (host && repo && row.kind === 'oss.list_submission' && row.community && row.network === 'github') {
      let details = cache.get(row.community);
      if (!details) {
        try {
          details = await inspectList(host, repo, row.community);
        } catch (error) {
          if (ctx.signal.aborted) throw error;
          details = 'The duplicate check could not finish. Check the list before submitting.';
          ctx.log.warn({ task_id: row.id }, 'List preparation could not finish');
        }
        cache.set(row.community, details);
      }
      text += ` ${details}`;
    }
    let settings = {};
    if (
      row.kind === 'oss.repo_settings' &&
      repo &&
      !row.repository_update &&
      data.product.line &&
      data.product.site?.startsWith('https://')
    ) {
      const topics =
        row.note
          ?.match(/\bTopics:\s*([a-zA-Z0-9, -]+)/i)?.[1]
          ?.split(',')
          .map((t) => t.trim().toLowerCase())
          .filter((t) => /^[a-z0-9][a-z0-9-]{0,49}$/.test(t))
          .slice(0, 20) ?? [];
      const fields = {
        repository: repo.repo.repository,
        homepage: data.product.site,
        description: data.product.line.slice(0, 350),
        topics,
      };
      settings = { repository_update: json({ state: 'suggested', fields, error: null }) };
    }
    await ctx.inOrg(orgId, async ({ trx }) => {
      await trx
        .updateTable('tasks')
        .set({ ...settings, preparation: text.slice(0, 6000), prepared_at: ctx.now })
        .where('org_id', '=', orgId)
        .where('product_id', '=', productId)
        .where('id', '=', row.id)
        .where('state', 'in', ['held', 'scheduled', 'preparing', 'needs_person'])
        .where(sql<boolean>`date_trunc('milliseconds',updated_at)=${row.updated_at}`)
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('products')
              .select('id')
              .where('org_id', '=', orgId)
              .where('id', '=', productId)
              .where('paused', '=', false)
              .where('state', '!=', 'archived'),
          ),
        )
        .execute();
    });
  }
}
