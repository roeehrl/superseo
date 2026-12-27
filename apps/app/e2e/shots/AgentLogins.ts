/** The logins that the sample world has, with a day of calls and one login that ended. */
import { buildMcpCall } from '../../../../packages/testing/src/builders/mcp_events_platform.ts';
import { codonic, type Fill, hours, people } from '../support/index.ts';

const fill: Fill = async ({ app }) => {
  await app.agent.administer.ok('product.list', {});
  await app.agent.operate.ok('product.list', {});
  const { build } = app;
  const { items } = (await app.as.owner.ok('mcp.login_list', {})) as {
    items: readonly { id: string; level: string }[];
  };
  const loginOf = (level: string) => {
    const found = items.find((login) => login.level === level);
    if (found === undefined) throw new Error(`Dana has no login of the level ${level}`);
    return found.id;
  };
  await app.as.owner.ok('mcp.login_end', { login_id: loginOf('read_only') });
  for (const [operation, outcome, ago] of [
    ['fact.list', 'ok', 1],
    ['draft.list', 'ok', 2],
    ['connection.connect', 'refused', 3],
    ['approval.list', 'ok', 5],
  ] as const)
    await buildMcpCall(build, {
      org_id: codonic.id,
      login_id: loginOf('administer'),
      identity_id: people.dana.identityId,
      operation,
      outcome,
      ...(outcome === 'refused' ? { refusal_reason: 'never' } : {}),
      at: build.at(-hours(ago)),
    });
};
export default fill;
