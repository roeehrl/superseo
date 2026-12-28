/**
 * The platform's own app at a provider: what its credential is made of, whether the provider takes it, and how
 * much of its quota is used and by whom. Chapter 18b section 5.7, chapter 24 section 8. The job
 * `connector.health_check` asks this of every row of `provider_apps`.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Connector, ConnectorContext, Credential } from './adapter.ts';
import { createContext, type Speaker } from './context.ts';
import type { Engine, HostOptions } from './engine.ts';
import { ConnectorError } from './errors.ts';
import type { SentRequest } from './http.ts';
import { quotasOf, useOf } from './use.ts';

/** One part of a credential, by the name that the adapters read. */
export interface AppPart {
  readonly name: string;
  readonly required: boolean;
}

/** The two parts of an OAuth client. */
export const oauthClientParts: readonly AppPart[] = [
  { name: 'client_id', required: true },
  { name: 'client_secret', required: true },
];
/** For an app whose credential is one key. */
export const oneKey = { says: 'one key', fits: /\S/ } as const;

export interface AppCredential {
  /** What one plain text is, where the app takes one. Null: it takes named parts alone. */
  readonly text: { readonly says: string; readonly fits: RegExp } | null;
  readonly parts: readonly AppPart[];
}

/** What a provider says of one quota of the app. */
export interface QuotaReading {
  /** Such as "YouTube". */
  readonly name: string;
  readonly used: number;
  /** Null: the provider names none. */
  readonly limit: number | null;
  /** Such as "units today". */
  readonly unit: string;
  readonly resets_at: Date | null;
}

export interface AppCheck {
  /** What a person of the platform should know though it answers. */
  readonly note?: string;
  /** What the provider itself says. Empty where it says nothing: then the host's own count is what there is. */
  readonly quotas: readonly QuotaReading[];
}

export interface PlatformApp extends Omit<Speaker, 'provider' | 'hosts' | 'limits'> {
  /** `provider_apps.provider`. */
  readonly key: string;
  readonly hosts: Connector['hosts'];
  /** Of the adapter that shares its pace with the check. Left out: a check takes from none. */
  readonly limits?: Connector['limits'];
  /** Null: the platform runs the service itself (`own_instance`), and there is no credential. */
  readonly credential: AppCredential | null;
  /** Whether the provider knows the app and its secret, with calls that cost next to nothing. Throws when not. */
  check(context: ConnectorContext): Promise<AppCheck>;
}

interface QuotaWords {
  readonly name: string;
  readonly unit: string;
}
/** A quota of the platform's app that the calls of an adapter use. */
export type AppQuota =
  /** One for all organizations. The host counts what goes out. */
  | (QuotaWords & {
      readonly of: 'app';
      readonly limit: number | null;
      /** When the count of now begins again. */
      ends(now: Date): Date;
      /** What one request takes. 1 when it is left out. */
      weigh?(request: SentRequest): number;
    })
  /** One for each connection, as its check read it. The busiest is what is shown. */
  | (QuotaWords & { readonly of: 'connection'; readonly limit: number });

/** It holds the credential: give it to `checkApp`, and to nothing else. */
export interface OpenedApp {
  readonly provider: string;
  readonly host: string;
  /** Null where the app has none. */
  readonly credential: string | null;
  readonly previous: string | null;
}

/** As `provider_apps` keeps it, by `app.record_provider_app_check` and `app.record_provider_app_quota`. */
export interface CheckedApp {
  readonly health: 'answering' | 'failing';
  /** Why it fails, or what a person should know though it answers. In words, and never a credential. */
  readonly detail: string | null;
  readonly took_ms: number;
  readonly quotas: readonly {
    readonly name: string;
    readonly used: number;
    readonly limit: number | null;
    readonly unit: string;
    readonly resets_at: string | null;
    readonly top: readonly { readonly org_id: string; readonly used: number }[];
  }[];
}

/** The parts that a stored credential lacks. */
export function missingParts({ text, parts }: AppCredential, credential: Credential): string[] {
  const { secret } = credential;
  if (text !== null && typeof secret === 'string' && text.fits.test(secret)) return [];
  return parts
    .filter(({ name, required }) => {
      const value = credential[name];
      return required && (typeof value !== 'string' || value === '');
    })
    .map(({ name }) => name);
}

export function createPlatformApps(options: HostOptions, engine: Engine) {
  const { connectors, secrets, clock, inOrg } = options;
  const { parts, readApp, safely } = engine;
  const appOf = (provider: string): PlatformApp | undefined =>
    connectors.find(({ platform_app }) => platform_app?.key === provider)?.platform_app;

  async function tried(app: PlatformApp, host: string, credential: string | null, signal?: AbortSignal) {
    const read = readApp(credential) ?? {};
    const speaker: Speaker = { ...app, provider: app.key, limits: app.limits ?? [] };
    const refused = (text: string) => new ConnectorError('app_refused', text, { provider: app.key });
    const missing = app.credential === null ? [] : missingParts(app.credential, read);
    if (missing.length > 0) throw refused(`The credential lacks these parts: ${missing.join(', ')}`);
    for (let again = false; ; again = true) {
      const made = createContext(parts, speaker, {
        // A limit that is counted for each organization has a count of its own for the platform.
        orgId: 'platform',
        host,
        app: read,
        ...(signal === undefined ? {} : { signal }),
      });
      try {
        return await app.check(made.context);
      } catch (error) {
        const isRefusal =
          error instanceof ConnectorError && ['app_refused', 'credential_refused'].includes(error.kind);
        // A token that was made from the credential may have ended before its time.
        made.forgetMints();
        if (!isRefusal || again) throw safely(error, made);
      }
    }
  }

  return {
    /**
     * Opens the platform's app for a check, in a transaction of the platform. Null: it is switched off, has no
     * credential, or no adapter calls the provider with it, so there is nothing to check.
     */
    async openApp(
      call: PortCall<Trx>,
      { provider, host = '' }: { readonly provider: string; readonly host?: string },
    ): Promise<OpenedApp | null> {
      const app = appOf(provider);
      if (app === undefined) return null;
      const row = await secrets.openPlatformApp(call, { provider, ...(host === '' ? {} : { host }) });
      if (row === null || !row.is_enabled) return null;
      if (row.credential === null && app.credential !== null) return null;
      return { provider, host, credential: row.credential, previous: row.previous };
    },

    /**
     * Asks the provider whether it takes the platform's app, and reads its quotas. Called with no transaction
     * open. `organizations` are those whose use is added up: all of them.
     */
    async checkApp(
      opened: OpenedApp,
      { organizations, signal }: { readonly organizations: readonly string[]; readonly signal?: AbortSignal },
    ): Promise<CheckedApp> {
      const { provider, host, credential, previous } = opened;
      const app = appOf(provider);
      if (app === undefined) throw new Error(`No adapter calls ${provider} with an app of the platform`);
      const began = clock.now().getTime();
      let detail: string | null = null;
      let health: CheckedApp['health'] = 'answering';
      let said: AppCheck = { quotas: [] };
      try {
        said = await tried(app, host, credential, signal);
        detail = said.note ?? null;
      } catch (error) {
        if (!(error instanceof ConnectorError) || error.kind === 'cancelled') throw error;
        health = 'failing';
        detail = error.message;
        if (previous !== null && ['app_refused', 'credential_refused'].includes(error.kind)) {
          try {
            // For 24 hours the calls go on with the one before, so nothing stands still yet.
            said = await tried(app, host, previous, signal);
            health = 'answering';
            detail = `Only the credential from before the change is taken. The new one: ${error.message}`;
          } catch (second) {
            if (!(second instanceof ConnectorError) || second.kind === 'cancelled') throw second;
          }
        }
      }
      const took_ms = clock.now().getTime() - began;
      const served = connectors.filter((connector) => connector.app === provider);
      const now = clock.now();
      const uses = await useOf({ inOrg, now, app: provider, host, connectors: served, organizations });
      const readings = new Map(said.quotas.map((reading) => [reading.name, reading]));
      const named = new Set<string>();
      const quotas: CheckedApp['quotas'][number][] = [];
      const add = (reading: QuotaReading, top: CheckedApp['quotas'][number]['top']) => {
        if (named.has(reading.name)) return;
        named.add(reading.name);
        quotas.push({ ...reading, resets_at: reading.resets_at?.toISOString() ?? null, top });
      };
      for (const { quota } of served.flatMap(quotasOf)) {
        const use = uses.get(quota.name);
        const { name, unit, limit } = quota;
        const resets_at = quota.of === 'app' ? quota.ends(now) : null;
        const counted = { name, unit, limit, used: use?.used ?? 0, resets_at };
        add(readings.get(name) ?? counted, use?.top ?? []);
      }
      for (const reading of said.quotas) add(reading, []);
      return { health, detail, took_ms, quotas };
    },
  };
}
