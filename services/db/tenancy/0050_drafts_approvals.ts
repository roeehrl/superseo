import { org, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    standing_approvals: org({
      adminRead: 'all',
      sample: (w) => ({
        org_id: w.orgId,
        kind: 'post_api',
        route: 'api',
        scope: {},
        fingerprint: 'a'.repeat(64),
        caps: { per_day: 1 },
        budget_cents: 1,
        ends_at: '2027-02-09T09:00:00Z',
        proposed_by_kind: 'person',
        venue_id: w.id('venue'),
        account_id: w.id('account'),
        product_id: w.id('product'),
        created_at: w.at,
      }),
    }),
    drafts: org({
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), venue_id: w.id('venue') }),
    }),
    draft_versions: org({
      sample: (w) => ({
        org_id: w.orgId,
        draft_id: w.id('draft'),
        version: 1,
        author_kind: 'person',
        body: 'Sample',
      }),
    }),
    guardrail_checks: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        check_key: 'text_tier',
        draft_version_id: w.id('draft-version'),
      }),
    }),
    approvals: org({
      sample: (w) => ({
        org_id: w.orgId,
        kind: 'item',
        operation: 'Sample',
        payload: {},
        payload_hash: 'a'.repeat(64),
        asked_by_kind: 'person',
        expires_at: '2027-01-19T09:00:00Z',
        waits_because: 'no_standing',
      }),
    }),
    placements: org({
      sample: (w) => ({
        org_id: w.orgId,
        venue_id: w.id('venue'),
        route: 'api',
        url: 'https://sample.example/page',
        posted_by_kind: 'platform',
        posted_at: w.at,
      }),
    }),
    links: org({
      sample: (w) => ({
        org_id: w.orgId,
        form: 'tagged',
        tag: w.id('tag'),
        destination: 'Sample',
        url: 'https://sample.example/page',
      }),
    }),
  },
  functions: {
    'app.short_link(text, text)': ['superseo_api'],
  },
} satisfies TenancyPart;
