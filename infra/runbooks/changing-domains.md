# Changing domains

Use this runbook when moving the platform to a new `BASE_DOMAIN` (or changing any of the individual host overrides).

## How origins are derived

The stack reads `BASE_DOMAIN` from `infra/.env` (bare host, optional port, no scheme, no path, no trailing slash). `infra/compose.yml` and `infra/compose.metrics.yml` derive every origin from it unless overridden:

| Variable | Default from `BASE_DOMAIN` |
|---|---|
| `APP_ORIGIN` | `https://${BASE_DOMAIN}` |
| `API_ORIGIN` | `https://api.${BASE_DOMAIN}` |
| `RUNNER_ORIGIN` | `https://runner.${BASE_DOMAIN}` |
| `ADMIN_ORIGIN` | `https://admin.${BASE_DOMAIN}` |
| `ADMIN_API_ORIGIN` | `https://admin-api.${BASE_DOMAIN}` |
| `DASHBOARDS_ORIGIN` | `${ADMIN_ORIGIN}:3000` (if `ADMIN_ORIGIN` has a custom port, set `DASHBOARDS_ORIGIN` explicitly) |

`infra/test/smoke.sh` and `infra/metrics/host/superseo-watch` apply the same fallback derivation when `*_ORIGIN` lines are omitted from `infra/.env`.

### What does **not** change on a normal domain move

- **Native app identifier (`dev.codonic.superseo`)** in `apps/app/app.config.ts` (`ios.bundleIdentifier` and `android.package`): permanent App Store, Play Console, and Firebase identity. Leave it unchanged unless migrating store apps.
- **External NimerPay hosts** (`checkout.codonic.dev`, `sandbox.checkout.codonic.dev` in `packages/connectors/src/providers/nimerpay/client.ts`; `billing.office.codonic.dev`, `sandbox.billing.office.codonic.dev` for the console): these belong to NimerPay, not SuperSEO. `CANCEL_URL` only changes if NimerPay itself moves.

## Checklist

1. **Prepare and lower DNS TTL.** Choose the new `<BASE_DOMAIN>` (and decide whether any of the 5 hosts use custom `*_ORIGIN` overrides). Lower TTL on the existing A records 24 hours before cutover.

2. **DNS records.** At the DNS host of the new domain, create five A records (no AAAA; at Cloudflare keep them "DNS only" with a grey cloud):

   | Name | Type | Value |
   |---|---|---|
   | `<BASE_DOMAIN>` | A | `<PUBLIC_ADDRESS>` |
   | `api.<BASE_DOMAIN>` | A | `<PUBLIC_ADDRESS>` |
   | `runner.<BASE_DOMAIN>` | A | `<PUBLIC_ADDRESS>` |
   | `admin.<BASE_DOMAIN>` | A | `<PRIVATE_ADDRESS>` |
   | `admin-api.<BASE_DOMAIN>` | A | `<PRIVATE_ADDRESS>` |

   Verify with:

   ```sh
   dig +short <BASE_DOMAIN> api.<BASE_DOMAIN> runner.<BASE_DOMAIN> admin.<BASE_DOMAIN> admin-api.<BASE_DOMAIN>
   ```

3. **Server environment (`infra/.env`).** Update `BASE_DOMAIN=<new>` (and any overridden `APP_ORIGIN`, `API_ORIGIN`, `RUNNER_ORIGIN`, `ADMIN_ORIGIN`, `ADMIN_API_ORIGIN`, `DASHBOARDS_ORIGIN`), `MAIL_FROM`, and `PAGER_MAIL_FROM`. Confirm `PAGER_MAIL_TO` is outside the new domain. **Mac:** run `node scripts/check-environment.ts` and confirm it exits `0`.

4. **Certificates.** Public names (`<BASE_DOMAIN>`, `api.`, `runner.`) obtain ACME certificates automatically via Caddy. For admin names (`admin.`, `admin-api.`):
   - If `ADMIN_CERTIFICATES=cloudflare`, ensure secret `dns_token` has `Zone: DNS: Edit` for the new zone.
   - If `ADMIN_CERTIFICATES=internal`, Caddy issues from its internal CA automatically.

   After step 5, confirm `superseo-watch` reports valid certificate expiry for all five new hostnames.

5. **Deploy and re-render edge.** Apply the stack (`infra/deploy.sh <commit>` or `docker compose up --detach --wait` on the server). Verify `/config.json` on both `APP_ORIGIN` and `ADMIN_ORIGIN` returns the new `api_origin`, and verify CSP `connect-src`/`img-src` headers allow the new API host and R2 bucket.

6. **R2 CORS.** On `R2_BUCKET_FILES`, update the CORS policy `AllowedOrigins` to include `https://<APP_HOST>` (`GET`, `PUT`) and remove the old origin after cutover.

7. **Mail domain (Brevo).** Add and authenticate the new sending domain (DKIM, Brevo code, and DMARC DNS records; keep open and click tracking **off**). Update the Brevo transactional webhook URL to `https://<API_HOST>/hooks/brevo` (keep Bearer auth and events `sent`, `delivered`, `hardBounce`, `softBounce`, `blocked`, `spam`, `invalid`, `error`, and `unsubscribed`). Verify `MAIL_FROM` and `PAGER_MAIL_FROM` use the authenticated domain. See [platform-mail-down.md](platform-mail-down.md) for DNS checks.

8. **Google Sign-in OAuth client.** Add authorized redirect URIs `https://<API_HOST>/auth/callback/google` and `https://<ADMIN_API_HOST>/auth/callback/google`. Keep the old URIs briefly during cutover, then remove them once traffic drains.

9. **Customer connector OAuth return URLs.** At each enabled OAuth connector provider app, update the redirect URI to `https://<API_HOST>/connect/<provider>/return` (derived from `API_ORIGIN` by `services/api/src/domain/connectors/port.ts`).

10. **GitHub App.** Update:
    - Homepage URL: `https://<APP_HOST>`
    - Callback URL: `https://<API_HOST>/connect/github/return`
    - Webhook URL: `https://<API_HOST>/hooks/github` (keep `webhook_secret`)

11. **Gmail Pub/Sub push endpoint.** Update the push subscription endpoint URL to `https://<API_HOST>/hooks/gmail` and authentication audience to `https://<API_HOST>/hooks/gmail`. Update `push_audience` in the Gmail connector credential on Connectors in the admin app.

12. **Reddit alert service webhook (if configured).** Update each organization's webhook target URL to `https://<API_HOST>/hooks/reddit_alert_service` (preserving its `connection` and `token` query parameters).

13. **NimerPay `billing/catalogue.yaml` (critical).** Pull the latest version first so the edit is not rejected as stale (use `NIMERPAY_SANDBOX_KEY` for `sandbox`, then `NIMERPAY_LIVE_KEY` for `live`):

    ```sh
    read -rs NIMERPAY_SANDBOX_KEY && export NIMERPAY_SANDBOX_KEY
    node scripts/ci/billing/catalogue.ts pull sandbox
    unset NIMERPAY_SANDBOX_KEY

    read -rs NIMERPAY_LIVE_KEY && export NIMERPAY_LIVE_KEY
    node scripts/ci/billing/catalogue.ts pull live
    unset NIMERPAY_LIVE_KEY
    ```

    Update `return_urls.sandbox` and `return_urls.live` to `["https://<APP_HOST>/settings"]`, and update `webhooks.main.url.sandbox` and `webhooks.main.url.live` to `"https://<API_HOST>/hooks/nimerpay"`. Push via `.github/workflows/billing.yml` (`npay catalogue push` to sandbox, then approve live). Confirm the webhook URL change is accepted and the endpoint is not disabled. `CANCEL_URL` only changes if NimerPay itself moves.

14. **Dedicated broker host (if deployed via `infra/compose.broker.yml`).** Update `RUNNER_ORIGIN=https://<RUNNER_HOST>` in the broker host's `.env` and restart the broker.

15. **Runner configuration (Mac mini / `infra/runner/superseo-runner`).** Update `RUNNER_ORIGIN=https://<RUNNER_HOST>` in `/opt/superseo-runner/.env` (or re-run `superseo-runner install --origin https://<RUNNER_HOST> ...`) and restart the runner. Verify `curl -sS https://<RUNNER_HOST>/readyz` returns `200` and the runner shows online on AdminRunners.

16. **Phone rebuild (Expo / EAS).** Update `SUPERSEO_API_ORIGIN` in `apps/app/eas.json` (and your shell export) to `https://<API_HOST>`. Rebuild iOS and Android `preview` and `production` builds and submit to TestFlight and Play. Leave `dev.codonic.superseo` unchanged in `apps/app/app.config.ts` — do **not** recreate Firebase, App Store, or Play apps unless changing store identity.

17. **Monitoring and uptime checks.** Update the five external checks (positive: `<APP_ORIGIN>/healthz`, `<API_ORIGIN>/readyz`, `<RUNNER_ORIGIN>/readyz`; negative: `<ADMIN_ORIGIN>/healthz`, `<ADMIN_API_ORIGIN>/healthz`) and update your Grafana bookmark to `DASHBOARDS_ORIGIN`.

18. **Coding agents / MCP clients.** Point clients to `https://<API_HOST>/mcp` and re-authorize OAuth logins (both the issuer and resource URI changed).

19. **Post-cutover verification.** Run `infra/test/smoke.sh` on the server; test email-link and Google sign-in on both web apps; send a test email and verify Brevo webhook delivery; verify the cancel link on `/sign-in`; verify a phone connects and receives push; remove old DNS records and old OAuth redirect URIs only after traffic has drained.
