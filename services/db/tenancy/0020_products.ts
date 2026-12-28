import { org, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    products: org({ sample: (w) => ({ org_id: w.orgId, key: w.id('key'), name: 'Sample' }) }),
    product_sources: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        kind: 'site',
        url: 'https://sample.example',
      }),
    }),
    product_profile: org({ sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), version: 1 }) }),
    facts: org({ sample: (w) => ({ org_id: w.orgId, statement: 'Sample' }) }),
    never_say: org({ sample: (w) => ({ org_id: w.orgId, value: 'Sample' }) }),
    name_rules: org({ sample: (w) => ({ org_id: w.orgId, kind: 'own_name', spelling: 'Sample' }) }),
    audiences: org({ sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), name: 'Sample' }) }),
  },
} satisfies TenancyPart;
