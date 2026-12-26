import { org, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    page_sets: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        dataset_source: 'Sample',
        completeness_min: 1,
        pilot_size: 25,
        kill_rule: 'Sample',
      }),
    }),
    site_pages: org({
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), url: 'https://sample.example/page' }),
    }),
    query_groups: org({
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), label: 'Sample', intent: 'task' }),
    }),
    search_queries: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        text: w.id('text'),
        origin: 'search_console',
      }),
    }),
    search_rows: org({
      monthly: { keptDays: null },
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        source: 'search_console',
        date: '2027-01-12',
        day_starts_at: '2027-01-12T00:00:00Z',
        data_state: 'fresh',
      }),
    }),
    audits: org({ sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), engine: 'search' }) }),
    audit_findings: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        audit_id: w.id('audit'),
        engine: 'search',
        check: w.id('check'),
        result: 'pass',
      }),
    }),
    tracked_queries: org({
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), text: 'Sample', engine: 'Sample' }),
    }),
    earned_links: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        from_url: 'https://sample.example/page',
        linked: true,
        found_by: 'Sample',
        to_url: 'https://sample.example',
      }),
    }),
    prompt_sets: org({ sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), version: 1 }) }),
    prompts: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        text: 'Sample',
        kind: 'best_of',
        origin: 'Sample',
      }),
    }),
    sample_rounds: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        prompt_set_id: w.id('prompt-set'),
        set_version: 1,
        trigger: 'schedule',
        opens_at: w.at,
      }),
    }),
    named_products: org({
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), name: 'Sample' }),
    }),
    answer_mentions: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        sample_id: w.id('sample'),
        sampled_at: w.at,
        named_product_id: w.id('named-product'),
        order: 1,
        stance: 'recommended',
      }),
    }),
    cited_sources: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        url: 'https://sample.example/page',
        host: 'Sample',
      }),
    }),
    answer_citations: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        sample_id: w.id('sample'),
        sampled_at: w.at,
        url: 'https://sample.example/page',
        host: 'Sample',
        position: 1,
      }),
    }),
    venue_listings: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        venue_id: w.id('venue'),
        kind: 'directory',
      }),
    }),
    agent_trials: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        kind: 'install',
        agent: 'Sample',
        image: 'Sample',
        instruction: 'Sample',
      }),
    }),
  },
} satisfies TenancyPart;
