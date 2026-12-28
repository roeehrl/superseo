/** The signing secret of a webhook: a row of `connection_secrets`, written and never shown again. */
import type { PortCall, SecretPlace, SecretsPort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { newSigningSecret } from './sign.ts';

const placeOf = (id: string): SecretPlace => ({ table: 'connection_secrets', id });

/**
 * For `event.webhook_save`: makes a secret and stores it. The row of `webhooks` takes `id` as its
 * `secret_id`, and the answer shows `secret` once.
 */
export async function makeSigningSecret(
  call: PortCall<Trx>,
  secrets: SecretsPort<Trx>,
  setBy: string | null,
): Promise<{ id: string; secret: string }> {
  const { trx, orgId, ids } = call;
  if (orgId === null) throw new Error('A webhook belongs to an organization');
  const id = ids.next();
  const secret = newSigningSecret();
  await trx
    .insertInto('connection_secrets')
    .values({
      id,
      org_id: orgId,
      used_for: 'webhook_signing',
      label: 'Signing secret of a webhook',
      ciphertext: await secrets.seal(call, placeOf(id), secret),
      set_by: setBy,
    })
    .execute();
  return { id, secret };
}

export async function openSigningSecret(
  call: PortCall<Trx>,
  secrets: SecretsPort<Trx>,
  webhook: { readonly id: string; readonly secret_id: string | null },
): Promise<string> {
  const { trx, orgId, clock } = call;
  const row =
    webhook.secret_id === null
      ? undefined
      : await trx
          .updateTable('connection_secrets')
          .set({ last_used_at: clock.now() })
          .where('org_id', '=', orgId)
          .where('id', '=', webhook.secret_id)
          .where('used_for', '=', 'webhook_signing')
          .returning(['id', 'ciphertext'])
          .executeTakeFirst();
  if (row === undefined) throw new Error(`Webhook ${webhook.id} has no signing secret`);
  return (await secrets.open(call, placeOf(row.id), row.ciphertext)).toString('utf8');
}
