import type { EventConsumer } from '../api.ts';
import { defineConsumer } from '../define.ts';
import { notifierOf } from './index.ts';

/** Made with the first events, since the services are not whole yet when the consumers are asked for. */
export default defineConsumer(
  (services): EventConsumer => ({
    name: 'notifier',
    take: (trx, orgId, events) => notifierOf(services).consumer.take(trx, orgId, events),
  }),
);
