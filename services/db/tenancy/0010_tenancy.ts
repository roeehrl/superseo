import { log, org, person, platform, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    identities: person({
      sample: (w) => ({ id: w.identityId, email: `${w.id('email')}@people.example`, name: 'Sample' }),
    }),
    organizations: org({
      adminRead: 'all',
      adminWrite: 'named',
      sample: (w) => ({ id: w.orgId, name: 'Sample' }),
    }),
    memberships: org({
      adminRead: 'all',
      sample: (w) => ({ id: w.membershipId, org_id: w.orgId, identity_id: w.identityId, role: 'member' }),
    }),
    org_settings: org({ adminRead: 'all', adminWrite: 'named', sample: (w) => ({ org_id: w.orgId }) }),
    invitations: org({
      adminWrite: 'named',
      sample: (w) => ({
        org_id: w.orgId,
        email: `${w.id('invited')}@people.example`,
        role: 'viewer',
        token_hash: Buffer.from(w.id('invitation-token')),
        expires_at: w.at,
      }),
    }),
    gui_prefs: person({ sample: (w) => ({ identity_id: w.identityId, app: 'app', mode: 'simple' }) }),
    notifications: org({
      adminRead: 'all',
      sample: (w) => ({
        id: w.id('notification'),
        org_id: w.orgId,
        event: 'standing.paused',
        record_kind: 'standing_approval',
        record_id: w.id('standing-approval'),
        urgency: 'stop',
      }),
    }),
    notification_rules: platform({
      sample: (w) => ({
        event: `sample.${w.id('event')}`,
        urgency: 'fyi',
        channels: ['in_app', 'digest'],
        reaches: 'approvers',
      }),
    }),
    notification_deliveries: log({
      adminRead: 'all',
      monthly: { keptDays: 90 },
      sample: (w) => ({
        org_id: w.orgId,
        notification_id: w.id('notification'),
        membership_id: w.membershipId,
        channel: 'email',
        step: 'first',
        due_at: w.at,
      }),
    }),
    notification_prefs: org({
      sample: (w) => ({
        org_id: w.orgId,
        membership_id: w.membershipId,
        event: 'standing.released',
        channel: 'email',
        is_on: false,
      }),
    }),
    notification_schedules: org({ sample: (w) => ({ org_id: w.orgId, membership_id: w.membershipId }) }),
    weekly_reviews: org({
      sample: (w) => ({ org_id: w.orgId, membership_id: w.membershipId, week_start: '2027-01-04' }),
    }),
    devices: person({
      sample: (w) => ({ identity_id: w.identityId, kind: 'ios', push_address: w.id('push-address') }),
    }),
  },
  functions: {
    'app.find_identity(text, citext)': ['superseo_api', 'superseo_admin'],
    'app.organizations_of_caller()': ['superseo_api'],
    'app.invitation_by_token(bytea)': ['superseo_api'],
    'app.people_of_org()': ['superseo_api', 'superseo_admin'],
    'app.mark_delivery(uuid, timestamptz, timestamptz, timestamptz, text, text)': ['superseo_api'],
    'app.delivery_by_message(text)': ['superseo_api'],
    'app.claim_device(text)': ['superseo_api'],
    'app.organization_ids()': ['superseo_system'],
  },
} satisfies TenancyPart;
