/** The connections of Codonic, as the mockup has them: one lost, one whose access ends, one of each kind. */
import { buildConnection } from '../../../../packages/testing/src/builders/connections_browser.ts';
import { buildProduct, buildProductSource } from '../../../../packages/testing/src/builders/product.ts';
import { codonic, days, type Fill, people } from '../support/index.ts';

const fill: Fill = async ({ app: { build } }) => {
  const common = {
    org_id: codonic.id,
    owner_id: people.dana.membershipId,
    connected_by: people.dana.membershipId,
    state: 'healthy',
    last_checked_at: build.at(-days(0.1)),
  } as const;
  const product = await buildProduct(build, { org_id: codonic.id, key: 'mrfix', name: 'MrFix' });
  const github = await buildConnection(build, {
    ...common,
    credential_kind: 'app_installation',
    label: 'GitHub App',
    external_id: '4711',
    external_name: 'codonic',
    scopes: ['contents:write', 'pull_requests:write'],
    can_write: true,
  });
  await buildProductSource(build, { org_id: codonic.id, product_id: product.id, connection_id: github.id });
  await buildConnection(build, {
    ...common,
    provider: 'google_search_console',
    kind: 'numbers',
    label: 'Google Search Console',
    external_id: 'search',
    external_name: 'mrfix.example',
    scopes: ['webmasters.readonly'],
  });
  await buildConnection(build, {
    ...common,
    provider: 'bing_webmaster',
    kind: 'numbers',
    credential_kind: 'api_key',
    label: 'Bing Webmaster Tools',
    external_id: 'bing',
    external_name: 'mrfix.example',
    state: 'lost',
  });
  await buildConnection(build, {
    ...common,
    provider: 'linkedin',
    kind: 'network',
    label: 'LinkedIn',
    external_id: 'dana',
    external_name: 'Dana Reyes',
    scopes: ['w_member_social'],
    can_write: true,
    access_ends_at: build.at(days(20)),
  });
  await buildConnection(build, {
    ...common,
    provider: 'gmail',
    kind: 'mail',
    label: 'Gmail',
    external_id: 'reach',
    external_name: 'dana@reach.codonic.dev',
    scopes: ['gmail.send', 'gmail.readonly'],
    can_write: true,
  });
};
export default fill;
