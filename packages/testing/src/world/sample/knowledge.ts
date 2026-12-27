/**
 * The entries of the platform's knowledge that the plans of the sample rest on. A database with the knowledge base
 * of `services/db/seed` has hundreds. The six here are added beside them, so that a plan names the same ones
 * everywhere. Chapter 16.
 */
import {
  buildKnowledgeItem,
  buildKnowledgeSource,
  buildKnowledgeSupport,
  buildKnowledgeVersion,
  buildOrgKnowledgePref,
} from '../../builders/knowledge_agents.ts';
import { codonic, people } from '../index.ts';
import { knowledge, products } from './ids.ts';
import type { Kit } from './kit.ts';

export async function seedKnowledge(kit: Kit): Promise<void> {
  const { moment } = kit;
  const items = [
    ['checkable_facts', 'answers', 'Engines answer from pages that state checkable facts', 'measured', 8],
    ['one_change', 'search', 'A page is changed once in a 28-day window', 'documented', 28],
    ['person_writes', 'communities', 'Community answers are written by a person', 'documented', 3],
    ['review_directories', 'answers', 'Review directories are cited in “best of” answers', 'measured', 71],
    ['slow_ramp', 'outreach', 'First emails stay under 12 a day for a new sender', 'practitioner', 22],
    ['maker_first', 'communities', 'A maker says so in the first two sentences', 'practitioner', 30],
    [
      'llms_file',
      'answers',
      'Publish llms.txt at the root of the site, for the engines',
      'vendor_published',
      120,
    ],
  ] as const;
  for (const [key, surface, title, evidence_strength, days] of items) {
    const isOld = days > 60;
    await buildKnowledgeItem(kit, {
      id: knowledge[key],
      key: `sample.${key}`,
      kind: key === 'one_change' ? 'fact' : 'tactic',
      surface,
      title,
      summary: title,
      statement: `${title}. It held in every account that was read for it.`,
      works_when: 'The page can be read without a script, and names its facts.',
      fails_when: 'The facts on the page are old.',
      product_types: ['business_platform', 'store_app', 'open_source'],
      mechanism: 'A reader can check what the page says.',
      mechanism_check: 'The page is read again after ten days.',
      effort_minutes: 25,
      lead_time_days: 14,
      evidence_strength,
      confidence: evidence_strength === 'practitioner' ? 'medium' : 'high',
      last_verified_at: moment(days, '02:00'),
      verify_every_days: 60,
      state: isOld ? 'due' : 'live',
      verify_due_at: isOld ? moment(days - 60, '02:00') : kit.ahead(60 - days, '02:00'),
      created_at: moment(80, '02:00'),
    });
    await buildKnowledgeSource(kit, {
      item_id: knowledge[key],
      url: `https://notes.example/${key.replaceAll('_', '-')}`,
      source_kind: evidence_strength === 'measured' ? 'measured' : 'documented',
      read_on: kit.day(days),
      created_at: moment(80, '02:00'),
    });
    await buildKnowledgeVersion(kit, {
      item_id: knowledge[key],
      version: 1,
      created_at: moment(80, '02:00'),
    });
  }
  await buildKnowledgeSupport(kit, { item_id: knowledge.checkable_facts });
  await buildOrgKnowledgePref(kit, {
    org_id: codonic.id,
    item_id: knowledge.maker_first,
    kind: 'pin',
    set_by: people.dana.membershipId,
    created_at: moment(20, '12:00'),
  });
  await buildOrgKnowledgePref(kit, {
    org_id: codonic.id,
    item_id: knowledge.review_directories,
    product_id: products.hopsesh,
    kind: 'veto',
    reason: 'No review directory lists command-line tools',
    set_by: people.lin.membershipId,
    created_at: moment(20, '12:10'),
  });
}
