import { org, secret, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    connections: org({
      sample: (w) => ({
        org_id: w.orgId,
        provider: 'github',
        kind: 'source',
        credential_kind: 'oauth',
        consent_expires_at: w.at,
      }),
    }),
    connection_secrets: secret({
      sample: (w) => ({
        id: w.id('id'),
        org_id: w.orgId,
        ciphertext: Buffer.from(w.id('ciphertext').replaceAll('-', '')),
        connection_id: w.id('connection'),
        slot: 'read',
      }),
    }),
    org_keys: secret({
      sample: (w) => ({
        org_id: w.orgId,
        wrapped_key: Buffer.from(w.id('wrapped-key').replaceAll('-', '')),
        master_key_id: 'Sample',
      }),
    }),
    runners: org({
      adminRead: 'all',
      adminWrite: 'named',
      sample: (w) => ({
        org_id: w.orgId,
        label: 'Sample',
        enroll_code_hash: Buffer.from(w.id('enroll-code').replaceAll('-', '')),
        enroll_expires_at: w.at,
      }),
    }),
    browser_profiles: org({
      walled: true,
      sample: (w) => ({ org_id: w.orgId, account_id: w.id('account'), place: 'cloud' }),
    }),
    browser_sessions: org({ sample: (w) => ({ org_id: w.orgId, kind: 'open_web', allow_list: ['sample'] }) }),
    vault_entries: secret({
      sample: (w) => ({
        org_id: w.orgId,
        account_id: w.id('account'),
        place: 'cloud',
        kind: 'password',
        label: 'Sample',
        origin: 'https://sample.example',
        sealed_to_key_id: 'Sample',
        sealed_value: Buffer.from('sealed'),
      }),
    }),
    recordings: org({
      walled: true,
      sample: (w) => ({ org_id: w.orgId, session_id: w.id('session'), place: 'cloud' }),
    }),
    handoffs: org({
      sample: (w) => ({ org_id: w.orgId, session_id: w.id('session'), reason: 'sign_in', lapses_at: w.at }),
    }),
    provider_apps: secret({
      holder: 'platform',
      sample: (w) => ({ provider: `p${w.id('provider').replaceAll('-', '')}`, name: 'Sample' }),
    }),
    provider_keys: secret({
      holder: 'platform',
      sample: (w) => ({
        id: w.id('id'),
        provider: `p${w.id('provider').replaceAll('-', '')}`,
        ciphertext: Buffer.from(w.id('ciphertext').replaceAll('-', '')),
        wrapped_key: Buffer.from(w.id('wrapped-key').replaceAll('-', '')),
        master_key_id: 'Sample',
      }),
    }),
  },
  functions: {
    'app.connections_by_external(text, text)': ['superseo_api'],
    'app.runner_by_enroll_code(bytea)': ['superseo_api'],
    'app.runner_by_key(bytea)': ['superseo_api'],
    'app.lock_cloud_slots()': ['superseo_api'],
    'app.provider_app_facts()': ['superseo_admin'],
    'app.set_provider_app_credential(uuid, bytea, bytea, text)': ['superseo_admin'],
    'app.switch_provider_app(uuid, boolean, text)': ['superseo_admin'],
    'app.share_provider_app_quota(uuid, jsonb)': ['superseo_admin'],
    'app.add_provider_app_host(uuid, text, text, text, bytea, bytea, text)': ['superseo_api'],
    'app.record_provider_app_check(uuid, text, text, integer, jsonb)': ['superseo_api'],
    'app.record_provider_app_quota(uuid, jsonb)': ['superseo_api'],
    'app.drop_previous_provider_app_credentials(timestamptz)': ['superseo_system'],
    'app.provider_key_facts()': ['superseo_admin'],
    'app.set_provider_key(uuid, text, bytea, bytea, text)': ['superseo_admin'],
    'app.mark_provider_key_used(text)': ['superseo_api'],
    'app.rewrap_platform_key(bytea, bytea, text)': ['superseo_api'],
  },
} satisfies TenancyPart;
