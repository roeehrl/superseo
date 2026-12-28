import { org, platform, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    venues: platform({ sample: (w) => ({ network: w.id('network'), name: 'Sample' }) }),
    venue_verifications: platform({ sample: (w) => ({ venue_id: w.id('venue') }) }),
    org_venue_overrides: org({ sample: (w) => ({ org_id: w.orgId, venue_id: w.id('venue') }) }),
    accounts: org({ sample: (w) => ({ org_id: w.orgId, venue_id: w.id('venue'), handle: 'Sample' }) }),
    venue_requests: org({
      adminRead: 'all',
      adminWrite: 'named',
      sample: (w) => ({ org_id: w.orgId, kind: 'add', name: 'Sample' }),
    }),
    product_venues: org({
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), venue_id: w.id('venue') }),
    }),
    listening_queries: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        venue_id: w.id('venue'),
        network: 'Sample',
        query: w.id('query'),
      }),
    }),
    opportunities: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        venue_id: w.id('venue'),
        url: 'https://sample.example/page',
        conversation_key: w.id('conversation-key'),
        origin: 'found',
      }),
    }),
  },
  functions: {
    'app.venue_provisional(text, text)': ['superseo_api'],
    'app.venue_mark_due(uuid)': ['superseo_api'],
    'app.venue_observe_removal(uuid, date)': ['superseo_api'],
  },
} satisfies TenancyPart;
