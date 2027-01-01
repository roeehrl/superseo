import { codonic, people, type TestApp } from '@superseo/api/testing';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import {
  buildAgentTrial,
  buildAudit,
  buildAuditFinding,
  buildPageSet,
  buildSitePage,
} from '@superseo/testing/builders/search_answers';
import { buildInstallPath } from '@superseo/testing/builders/stores_oss';
import { afterAll, beforeAll } from 'vitest';
import { conforms } from '../../conforms.ts';
import {
  buildChange,
  buildRepository,
  buildTrialAgents,
  createSourceWorld,
  patch,
  type SourceWorld,
} from './source/world.ts';

const org_id = codonic.id;
let world: SourceWorld;
let app: TestApp;
beforeAll(async () => {
  world = await createSourceWorld();
  app = world.app;
  await buildTrialAgents(app);
});
afterAll(() => app.close());

const product = async () => (await buildProduct(app.build, { org_id })).id;
const source = async (values: Partial<Parameters<typeof buildProductSource>[1]> = {}) =>
  buildProductSource(app.build, { org_id, product_id: await product(), ...values });
const page = async () => buildSitePage(app.build, { org_id, product_id: await product() });
const finding = async () => {
  const product_id = await product();
  const audit = await buildAudit(app.build, { org_id, product_id });
  return buildAuditFinding(app.build, { org_id, product_id, audit_id: audit.id });
};
/** A change that a pull request made, on its site. */
const placement = async () => {
  const site = await source({ url: 'https://pad.dev', indexnow_key: 'a1b2c3d4e5f6' });
  const { version_id, venue_id } = await buildChange(app, site);
  const made = await buildPlacement(app.build, {
    org_id,
    product_id: site.product_id,
    venue_id,
    route: 'pull_request',
    draft_version_id: version_id,
    pr_state: 'merged',
    state: 'live',
    live_verified_at: app.build.at(),
    verified_by: 'api',
  });
  // So that no address of one call was sent by the call before.
  const url = `https://pad.dev/page-${app.build.next()}`;
  await patch(app, 'draft_versions', version_id, {
    change_set: JSON.stringify([{ path: 'content/a.md', before: null, after: 'A', url }]),
  });
  return made;
};
const trial = async () => buildAgentTrial(app.build, { org_id, product_id: await product() });

conforms('main', 'source', () => app, {
  'source.list': async () => ({ product_id: (await source()).product_id }),
  'source.add': async () => ({ product_id: await product(), url: 'https://codonic.dev' }),
  'source.update': async () => ({
    source_id: (await source({ kind: 'repository' })).id,
    pr_paths: ['content'],
    pr_base_branch: 'main',
  }),
  'source.remove': async () => ({ source_id: (await source()).id }),
  'source.read': async () => {
    const { id, url } = await source();
    world.outside.pages.set(url ?? '', { text: 'A page' });
    return { source_id: id };
  },
  'source.audit_start': async () => ({ source_id: (await source()).id }),
  'source.audit_get': async () => ({ product_id: (await finding()).product_id }),
  'source.finding_list': async () => ({ product_id: (await finding()).product_id }),
  'source.finding_update': async () => ({
    finding_id: (await finding()).id,
    action: 'dismiss',
    reason: 'It is meant so',
  }),
  'source.page_list': async () => ({ product_id: (await page()).product_id }),
  'source.page_get': async () => ({ page_id: (await page()).id }),
  'source.page_update': async () => ({ page_id: (await page()).id, left_alone: true }),
  'source.page_set_list': async () => {
    const set = await buildPageSet(app.build, { org_id, product_id: await product() });
    return { product_id: set.product_id };
  },
  'source.page_set_update': async () => {
    const set = await buildPageSet(app.build, { org_id, product_id: await product() });
    return { page_set_id: set.id, name: 'Formats' };
  },
  'source.pull_request_open': async () => {
    const repository = await buildRepository(app);
    const task = await buildTask(app.build, {
      org_id,
      product_id: repository.product_id,
      kind: 'search.site_fix',
      state: 'preparing',
    });
    return { draft_id: (await buildChange(app, repository, { task_id: task.id })).draft_id };
  },
  'source.pull_request_list': async () => ({ product_id: (await placement()).product_id ?? '' }),
  'source.pull_request_get': async () => ({ placement_id: (await placement()).id }),
  'source.indexnow_submit': async () => ({ placement_id: (await placement()).id }),
  'source.release_draft_save': async () => {
    const { draft_id } = await buildChange(app, await buildRepository(app));
    await patch(app, 'drafts', draft_id, { route: 'api' });
    return { draft_id, tag: 'v0.9.0' };
  },
  'source.metadata_set': async () => {
    const { product_id, repository } = await buildRepository(app, {
      connection: { scopes: ['administration:write'] },
    });
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      kind: 'oss.repo_settings',
      state: 'held',
      route: 'by_hand',
    });
    return {
      task_id: task.id,
      repository,
      description: 'An app',
      homepage: 'https://pad.dev',
      topics: ['macos'],
    };
  },
  'source.label_set': async () => {
    const { product_id } = await buildRepository(app);
    const issues = [{ number: 12, add: ['good first issue'], remove: [] }];
    // The maintainer accepted it, so that an agent of the platform may set it too.
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      kind: 'oss.first_issues',
      state: 'done',
      proof: { issues },
      completed_by: people.dana.membershipId,
    });
    return { task_id: task.id, issues };
  },
  'source.install_list': async () => ({
    product_id: (await buildInstallPath(app.build, { org_id, product_id: await product() })).product_id,
  }),
  'source.install_save': async () => ({
    product_id: await product(),
    kind: 'homebrew_tap',
    name: 'codonic/pad',
  }),
  'source.trial_start': async () => ({
    product_id: (await source()).product_id,
    agent: 'claude-code',
    check_command: 'pad --version',
  }),
  'source.trial_list': async () => ({ product_id: (await trial()).product_id }),
  'source.trial_get': async () => ({ trial_id: (await trial()).id }),
});
