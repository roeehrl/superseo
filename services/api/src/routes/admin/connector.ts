import { isOwnInstance, isProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { connectorsShown } from '@superseo/api-contract/ops/admin/connector';
import type { WriteContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import {
  adapters,
  type ConnectorFacts,
  canBeChecked,
  changesAhead,
  checkCredential,
  connectorPage,
  connectorsInUse,
  connectorsWithoutCredential,
  findConnector,
  holdsNoCredential,
  limitsOf,
  partsOf,
  sayConnected,
  shareQuota,
  showConnector,
  showConnectorDetail,
  showConnectors,
  switchConnector,
} from '../../domain/connections/index.ts';

/** The worker makes the live call. Asked twice before it ran, it is one check. */
const queueCheck = (ctx: WriteContext, { id }: ConnectorFacts) =>
  ctx.enqueue({
    kind: 'connector.health_check',
    payload: { connector_id: id },
    key: `connector.health_check:${id}`,
  });

const ownAccess = (name: string): string =>
  `The platform holds no credential at ${name}: each customer brings their own access.`;

export default adminRoutes(contracts, {
  'connector.list': {
    async run(ctx, input) {
      const known = await adapters();
      const { facts, next_cursor } = await connectorPage(ctx, input);
      const others = await connectorsWithoutCredential(ctx);
      return {
        items: await showConnectors(ctx, facts),
        next_cursor,
        without_credential: others.flatMap(({ id, provider: key, name, is_enabled }) =>
          isProviderKey(key)
            ? [
                {
                  id,
                  provider: key,
                  name,
                  how: provider(key).connect.steps,
                  limits: limitsOf(key, known.get(key)),
                  is_enabled,
                },
              ]
            : [],
        ),
        dated_changes: changesAhead(ctx.now),
      };
    },
  },

  'connector.get': {
    run: async (ctx, input) => showConnectorDetail(ctx, await findConnector(ctx, input.connector_id)),
  },

  'connector.key_set': {
    async run(ctx, { connector_id, credential }) {
      const facts = await findConnector(ctx, connector_id);
      if (holdsNoCredential(facts.provider)) throw refuse.invalid('connector_id', ownAccess(facts.name));
      if (isOwnInstance(facts.provider)) {
        const says = `The platform runs ${facts.name} itself. It needs no key.`;
        throw refuse.invalid('connector_id', says);
      }
      checkCredential(partsOf(facts.provider, await adapters()), credential);
      const { host } = facts;
      await ctx.secrets.setPlatformSecret(
        ctx.port,
        { table: 'provider_apps', key: host === '' ? facts.provider : `${facts.provider}@${host}` },
        typeof credential === 'string' ? credential : JSON.stringify(credential),
      );
      ctx.record({ kind: 'connector', id: facts.id, name: facts.name });
      ctx.audit({ details: { provider: facts.provider, host, replaced: facts.has_credential } });
      // One that is switched off is checked when it is switched on again.
      if (facts.is_enabled) {
        await queueCheck(ctx, facts);
        if (facts.provider === 'nimerpay') {
          await ctx.enqueue({ kind: 'billing.catalogue', payload: {}, key: 'billing.catalogue' });
        }
      }
      return showConnector(ctx, await findConnector(ctx, connector_id));
    },
  },

  'connector.check': {
    async run(ctx, { connector_id }) {
      let asked: ConnectorFacts[];
      if (connector_id === undefined) {
        asked = await connectorsInUse(ctx);
        if (asked.length === 0) throw refuse.state('empty', 'No connector holds a key.', 'connector.key_set');
      } else {
        const facts = await findConnector(ctx, connector_id);
        if (holdsNoCredential(facts.provider)) throw refuse.invalid('connector_id', ownAccess(facts.name));
        if (!facts.is_enabled) {
          throw refuse.state('off', 'Nothing calls it until it is switched on.', 'connector.enable');
        }
        if (!canBeChecked(facts)) {
          throw refuse.state('without a key', 'Its owner sets one first.', 'connector.key_set');
        }
        asked = [facts];
      }
      for (const facts of asked) await queueCheck(ctx, facts);
      const [first] = asked;
      if (first !== undefined) {
        ctx.record({
          kind: 'connector',
          id: first.id,
          name: asked.length === 1 ? first.name : `${asked.length} connectors`,
        });
      }
      const shown = asked.slice(0, connectorsShown);
      ctx.audit({ details: { asked: asked.length, connectors: shown.map(({ id }) => id) } });
      return { asked: asked.length, connectors: await showConnectors(ctx, shown), asked_at: ctx.now };
    },
  },

  'connector.quota_set': {
    async run(ctx, { connector_id, shares }) {
      const facts = await findConnector(ctx, connector_id);
      if (holdsNoCredential(facts.provider)) throw refuse.invalid('connector_id', ownAccess(facts.name));
      return showConnectorDetail(ctx, await shareQuota(ctx, facts, shares));
    },
  },

  'connector.disable': {
    async would(ctx, { connector_id }) {
      const facts = await findConnector(ctx, connector_id);
      const already = facts.is_enabled ? '' : ' It is so already.';
      return {
        what: `Nothing uses ${facts.name} until it is switched on again: ${await sayConnected(ctx, facts)}. What collects or sends there waits, and nothing is deleted.${already}`,
      };
    },
    async run(ctx, { connector_id, reason }) {
      const facts = await findConnector(ctx, connector_id);
      return showConnector(ctx, await switchConnector(ctx, facts, false, reason));
    },
  },

  'connector.enable': {
    async would(ctx, { connector_id }) {
      const facts = await findConnector(ctx, connector_id);
      const already = facts.is_enabled ? ' It is so already.' : '';
      return {
        what: `${facts.name} is used again: ${await sayConnected(ctx, facts)}. What waited to collect or to send there goes on.${already}`,
      };
    },
    async run(ctx, { connector_id, reason }) {
      const facts = await findConnector(ctx, connector_id);
      const after = await switchConnector(ctx, facts, true, reason);
      if (!facts.is_enabled && canBeChecked(facts) && !holdsNoCredential(facts.provider)) {
        await queueCheck(ctx, facts);
        if (facts.provider === 'nimerpay') {
          await ctx.enqueue({ kind: 'billing.catalogue', payload: {}, key: 'billing.catalogue' });
        }
      }
      return showConnector(ctx, after);
    },
  },
});
