import { org, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    store_listings: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        store: 'app_store',
        locale: w.id('locale'),
        fields: {},
        read_via: 'api',
        read_at: w.at,
        last_checked_at: w.at,
      }),
    }),
    store_experiments: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        store: 'app_store',
        locale: 'Sample',
        element: 'icon',
      }),
    }),
    store_reviews: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        store: 'app_store',
        external_review_id: w.id('external-review-id'),
        stars: 1,
        written_at: w.at,
      }),
    }),
    capture_scripts: org({ sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), scene: 1 }) }),
    assets: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        kind: 'screenshot',
        file_id: w.id('file'),
      }),
    }),
    install_paths: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        kind: 'homebrew_tap',
        name: w.id('name'),
      }),
    }),
  },
} satisfies TenancyPart;
