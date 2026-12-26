import { org, orgPrivate, platform, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    evaluations: platform({ sample: (w) => ({ task: w.id('task') }) }),
    eval_runs: platform({
      sample: (w) => ({ evaluation_id: w.id('evaluation'), task: 'Sample', candidate: {} }),
    }),
    knowledge_items: platform({
      sample: () => ({
        kind: 'tactic',
        title: 'Sample',
        surface: 'search',
        evidence_strength: 'documented',
        confidence: 'high',
      }),
    }),
    learning_proposals: org({
      adminWrite: 'named',
      platformRows: 'hidden',
      platformRow: () => ({ scope: 'platform' }),
      sample: (w) => ({ org_id: w.orgId, kind: 'add', origin: 'scan', scope: 'organization' }),
    }),
    knowledge_sources: platform({
      sample: (w) => ({
        item_id: w.id('item'),
        url: 'https://sample.example/page',
        source_kind: 'documented',
        read_on: '2027-01-12',
      }),
    }),
    knowledge_versions: platform({
      appendOnly: true,
      sample: (w) => ({ item_id: w.id('item'), version: 1 }),
    }),
    knowledge_support: platform({
      sample: (w) => ({
        item_id: w.id('item'),
        org_hash: Buffer.from(w.id('org-hash').replaceAll('-', '')),
        direction: 'supports',
      }),
    }),
    org_knowledge_prefs: org({
      adminRead: 'all',
      sample: (w) => ({ org_id: w.orgId, item_id: w.id('item'), kind: 'pin' }),
    }),
    agent_types: platform({
      sample: (w) => ({ key: w.index === 0 ? 'orchestrator' : 'supervisor', name: 'Sample' }),
    }),
    agents: org({ sample: (w) => ({ org_id: w.orgId, kind: 'orchestrator', agent_type: 'orchestrator' }) }),
    instructions: org({
      adminWrite: 'named',
      platformRows: 'shared',
      platformRow: () => ({ layer: 'platform' }),
      sample: (w) => ({ org_id: w.orgId, layer: 'organization' }),
    }),
    instruction_versions: org({
      adminWrite: 'named',
      platformRows: 'shared',
      sample: (w) => ({
        org_id: w.orgId,
        instruction_id: w.id('instruction'),
        version: 1,
        author_kind: 'person',
      }),
    }),
    instruction_cases: org({
      sample: (w) => ({ org_id: w.orgId, task: 'Sample', inputs: {}, expected: {} }),
    }),
    playbook_versions: platform({ sample: (w) => ({ product_type: 'store_app', version: w.index + 1 }) }),
    org_lessons: org({
      sample: (w) => ({
        org_id: w.orgId,
        statement: 'Sample',
        scope: 'product',
        product_id: w.id('product'),
        answer_by: '2027-01-19T09:00:00Z',
        default_action: 'wait',
      }),
    }),
    runs: org({
      sample: (w) => ({
        org_id: w.orgId,
        agent_type: 'orchestrator',
        trigger: 'event',
        budget_micros: 1,
        max_steps: 1,
      }),
    }),
    agent_directives: org({
      sample: (w) => ({ org_id: w.orgId, product_id: w.id('product'), kind: 'budget_share' }),
    }),
    chat_threads: orgPrivate({
      sample: (w) => ({ org_id: w.orgId, owner_identity_id: w.identityId, agent_type: 'orchestrator' }),
    }),
    chat_messages: orgPrivate({
      sample: (w) => ({
        org_id: w.orgId,
        thread_id: w.id('thread'),
        owner_identity_id: w.identityId,
        author: 'person',
      }),
    }),
    agent_notes: org({ sample: (w) => ({ org_id: w.orgId, agent_id: w.id('agent'), body: 'Sample' }) }),
    run_steps: org({
      monthly: { keptDays: null },
      sample: (w) => ({ org_id: w.orgId, run_id: w.id('run'), seq: 1, kind: 'model_call' }),
    }),
    run_content: org({
      adminRead: 'none',
      walled: true,
      sample: (w) => ({ org_id: w.orgId, run_id: w.id('run'), direction: 'input', kind: 'job', content: {} }),
    }),
    model_calls: org({
      adminRead: 'all',
      adminWrite: 'named',
      platformRows: 'hidden',
      monthly: { keptDays: null },
      sample: (w) => ({
        org_id: w.orgId,
        task: 'Sample',
        provider: 'Sample',
        model: 'Sample',
        outcome: 'ok',
      }),
    }),
    budgets: org({
      sample: (w) => ({ org_id: w.orgId, subject: 'organization', period: 'day', amount_micros: 1 }),
    }),
  },
  functions: {
    'app.decisions_on_shared_lessons()': ['superseo_api'],
    'app.open_thread_on(text)': ['superseo_api'],
  },
} satisfies TenancyPart;
