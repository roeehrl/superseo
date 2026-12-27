/** The logins that the sample world has, with a day of calls and one login that ended. */
import { buildMcpCall } from '../../../../packages/testing/src/builders/mcp_events_platform.ts';
import { codonic, type Fill, hours, people } from '../support/index.ts';

const fill: Fill = async ({ app }) => {
  await app.agent.administer.ok('product.list', {});
  await app.agent.operate.ok('product.list', {});
  const { build } = app;
  for (const [operation, outcome, ago] of [
    ['fact.list', 'ok', 1],
    ['draft.list', 'ok', 2],
    ['connection.connect', 'refused', 3],
    ['approval.list', 'ok', 5],
  ] as const)
    await buildMcpCall(build, {
      org_id: codonic.id,
      identity_id: people.dana.identityId,
      operation,
      outcome,
      at: build.at(-hours(ago)),
    });
};
export default fill;
