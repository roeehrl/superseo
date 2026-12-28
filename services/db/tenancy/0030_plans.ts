import { org, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    plans: org({ sample: (w) => ({ org_id: w.orgId, product_id: w.id('product') }) }),
    campaigns: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        audience_id: w.id('audience'),
        name: 'Sample',
        answer_by: '2027-01-19T09:00:00Z',
        default_action: 'accept',
      }),
    }),
    plan_items: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        plan_id: w.id('plan'),
        surface: 'search',
        title: 'Sample',
        confidence: 'low',
        answer_by: '2027-01-19T09:00:00Z',
        default_action: 'accept',
      }),
    }),
    tasks: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        kind: 'search.connect',
        engine: 'search',
        title: 'Sample',
        reason: 'Sample',
        due_date: '2027-01-12',
      }),
    }),
  },
} satisfies TenancyPart;
