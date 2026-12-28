# A payment, or NimerPay

## When this applies

- A plan was paid for, and Settings does not show it.
- NimerPay on Connectors in the admin app says "Failing its check".
- NimerPay wrote that it switched our webhook address off.
- `billing.read` or `billing.forget` stands as failed in AdminOperations.
- A customer says that they were charged after they had left, or somebody who left can still cancel the plan.

NimerPay sells the plans, charges, and writes to the customers. The platform keeps a copy of what it says, and the plan of an organization follows from that copy
alone. "The console" is NimerPay's external host `https://billing.office.codonic.dev`, and for test money `https://sandbox.billing.office.codonic.dev` (independent of SuperSEO's `BASE_DOMAIN`).

## What the platform does by itself

- NimerPay sends an event that was not taken ten times, over about three days.
- Every customer is read again each day at 04:40 UTC, and whatever was missed is put right then.
- While NimerPay does not answer, nothing is sold and everybody keeps what they have paid for. A plan ends when the access that was paid for does.

## What you do

1. **Did the event arrive?** Console, Webhooks, the endpoint `main`: each delivery has our answer.

   | Our answer | It means | Do |
   |---|---|---|
   | 204 | Taken, or of nobody we know | See 2 |
   | 400 | Signed with another secret, or it comes from the other system, sandbox or live | Step 4 |
   | 503 | No key or no secret here, the connector is switched off, or the database did not answer | Connectors, and `infra/deploy.sh --status` |
   | None | The server was not reached | `curl -i https://api.<base-domain>/healthz` |

   Then switch the endpoint on again if it is off (`webhooks.endpoints.enable`), and send what was missed (`webhooks.deliveries.replay`). An event that comes twice counts once.
2. **What do the jobs say?** **Server:**

   ```
   docker compose run --rm ops read job.list --kind billing.read --limit 20
   docker compose run --rm ops read job.list --kind billing.forget --limit 20
   journalctl CONTAINER_NAME=superseo-worker-1 -o cat --since -1h | grep billing | tail -n 20
   ```

   "Try again" is on the job in AdminOperations.
3. **"NimerPay sells the plan ..., and it is not saved in the admin app".** Somebody paid for a plan that has no limits here. Save it with its limits (part 13b, A3 of [FIRST-SETUP.md](../FIRST-SETUP.md)). Whoever waited gets
   it by itself within a minute.
4. **The secret, or the key.** Roll the secret in the console (`webhooks.endpoints.roll_secret`). For 24 hours events carry both signatures: set the new one on Connectors within that day, with the key, since all parts of an application are
   given together. Never set a key of the sandbox on the server that has sold for real money.

**What only the console can do**

| What | How |
|---|---|
| Give a plan without a payment | A grant by hand (`grants.issue_manual`) of the kind `plan`, with the field `plan` and the key of the plan. It shows here like one that was bought |
| Give money back | `payments.refund`. **WARNING: it gives the money back and nothing else — the standing plan grant stays active, and the next period is charged again.** Whenever the customer is to leave or lose access, **first end the subscription at once** (`subscriptions.cancel`, `when: now`), then refund. A refund request with the reason `withdrawal` does both. The webhook handler logs a high-severity `refund_on_active_subscription` error when `refund.succeeded` arrives for an active non-cancelling subscription. |
| Take a plan off sale | Not in the console: `archived: true` in `billing/catalogue.yaml`. Our own "offered" only hides it on Settings, and NimerPay's page goes on offering it to those who pay for another plan |

**Charged after leaving.** An organization that is deleted here is deleted there by the job `billing.forget`. NimerPay refuses that while a payment has no outcome or is disputed. The plan is then cancelled meanwhile, and the job tries for 14 days. If it failed after that: in the console end what is open (the payment, the dispute), then delete the
customer (`customers.delete`), whose id is `ext:<organization id>`. The id stands in the failed job. Refund what was charged since.

**An owner left, and can still cancel.** The next owner becomes the one whom NimerPay writes to, within a day. Until the new address is confirmed, or for some days, the public page to cancel still takes the old one. To end that at once: confirm the new address in the console (`customers.confirm_email`).

**What was bought with test money** before the change to live and is still in the sandbox costs nobody anything. To clean it up, reset the product there (`sandbox.reset`).

## It is over when

"Send a test" on the endpoint (`webhooks.endpoints.send_test`) says 204, "Check now" on the connector says "Answering", no `billing` job stands as failed, and Settings of the customer shows the plan that the console shows.
