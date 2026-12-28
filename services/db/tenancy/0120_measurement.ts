import { log, org, platform, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    metric_defs: platform({
      sample: (w) => ({ key: w.id('key'), surface: 'Sample', unit: 'Sample', aggregation: 'Sample' }),
    }),
    metric_sources: org({
      adminRead: 'all',
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), source: w.id('source') }),
    }),
    collector_runs: org({
      adminRead: 'all',
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        metric_source_id: w.id('metric-source'),
      }),
    }),
    metric_snapshots: log({
      monthly: { keptDays: null },
      sample: (w) => ({
        org_id: w.orgId,
        metric_key: 'Sample',
        source: 'Sample',
        day: '2027-01-12',
        time_zone: 'Sample',
        value: 1,
      }),
    }),
    samples: org({
      monthly: { keptDays: null },
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        kind: 'ai_answer',
        engine: w.id('engine'),
        prompt_id: w.id('prompt'),
        round_id: w.id('round'),
        run_no: 1,
        interface: 'api',
      }),
    }),
    link_clicks: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        link_id: w.id('link'),
        day: '2027-01-12',
      }),
    }),
    annotations: org({
      adminWrite: 'named',
      platformRows: 'shared',
      sample: (w) => ({ org_id: w.orgId, kind: 'release', starts_on: '2027-01-12', source: 'Sample' }),
    }),
    mechanism_checks: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        check_key: 'Sample',
        due_by: '2027-01-12',
        task_id: w.id('task'),
      }),
    }),
    readings: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        block_start: '2026-12-14',
        block_end: '2027-01-10',
        due_on: '2027-01-11',
      }),
    }),
    revisions: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        campaign_id: w.id('campaign'),
        subject: 'Sample',
        insight_ids: [w.id('insight')],
        diff: '[]',
        reasoning: 'Sample',
        expected_effect: 'Sample',
        answer_by: w.at,
        default_action: 'accept',
      }),
    }),
    insights: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        surface: 'Sample',
        kind: 'Sample',
        sentence: 'Sample',
        confidence: 'fact',
        confidence_reason: 'Sample',
      }),
    }),
  },
  functions: {
    'app.save_platform_annotation(text, text, text, date, date, text)': ['superseo_api', 'superseo_system'],
  },
} satisfies TenancyPart;
