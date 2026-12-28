/** The flow: what a text goes through until it is live, and how many are at each step now. Chapter 23 section 2. */
import type { DiagramNodeRow } from '@superseo/api-contract/ops/main/product';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { type Asked, type Drawing, madeId } from './drawing.ts';

type Step = 'draft' | 'checks' | 'flagged' | 'reader' | 'approve' | 'sent_back' | 'leaves' | 'live';

const steps: readonly {
  readonly key: Step;
  readonly title: string;
  readonly kind: DiagramNodeRow['kind'];
  readonly what: string;
}[] = [
  { key: 'draft', title: 'Draft', kind: 'agent', what: 'An agent or a person writes it.' },
  {
    key: 'checks',
    title: 'Checks',
    kind: 'platform',
    what: 'Every version is checked: its claims against the fact sheet, the never-say list and the rules of the place.',
  },
  {
    key: 'flagged',
    title: 'A check says no',
    kind: 'refused',
    what: 'It is written again before it can go on.',
  },
  {
    key: 'reader',
    title: 'Second reader',
    kind: 'agent',
    what: 'Under a standing approval another agent reads it with fresh eyes. What it doubts waits for a person.',
  },
  {
    key: 'approve',
    title: 'Approve',
    kind: 'person',
    what: 'A person reads it and says yes, or sends it back.',
  },
  { key: 'sent_back', title: 'Sent back', kind: 'refused', what: 'A person said what has to change.' },
  {
    key: 'leaves',
    title: 'Post',
    kind: 'platform',
    what: 'It leaves at its time, by the route of its place.',
  },
  { key: 'live', title: 'Live', kind: 'outside', what: 'The platform saw it at its place.' },
];

/** The step a draft is at, from its state and that of its newest version. */
const stepOfDraft = sql<Step>`case
  when d.state in ('flagged', 'sent_back') then d.state
  when d.state = 'approved' then 'leaves'
  when d.second_reader_since is not null then 'reader'
  when d.state = 'waiting_approval' then 'approve'
  when v.check_state = 'checking' then 'checks'
  else 'draft' end`;

const mostNamed = 10;

export async function drawFlow(ctx: ReadContext, { product }: Asked, drawing: Drawing): Promise<void> {
  const { rows } = await sql<{
    id: string;
    title: string;
    step: Step;
    n: number;
    kind: string;
    url: string | null;
  }>`
    select id, title, step, kind, url, (count(*) over (partition by step))::integer as n from (
      select d.id, coalesce(nullif(d.title, ''), e.name) as title, ${stepOfDraft} as step, 'draft' as kind,
        null::text as url, d.updated_at as at
      from drafts d join venues e on e.id = d.venue_id
        left join lateral (select check_state from draft_versions x
          where x.org_id = d.org_id and x.draft_id = d.id order by x.version desc limit 1) v on true
      where d.org_id = ${ctx.orgId} and d.product_id = ${product.id} and d.state not in ('sent', 'discarded')
      union all
      select p.id, e.name, 'live', 'placement', p.url, p.posted_at
      from placements p join venues e on e.id = p.venue_id
      where p.org_id = ${ctx.orgId} and p.product_id = ${product.id} and p.state = 'live'
    ) at_steps order by at desc, id`.execute(ctx.trx);
  const idOf = (step: Step) => madeId(product.id, 'flow', step);
  for (const { key, title, kind, what } of steps) {
    const here = rows.filter(({ step }) => step === key);
    const [first] = here;
    drawing.node(
      { id: idOf(key), title, kind, holds: first?.n ?? 0 },
      {
        what,
        sources: here
          .slice(0, mostNamed)
          .map(({ id, title: name, kind: of, url }) => ({ kind: of, id, name, url })),
      },
    );
  }
  const line = (from: Step, to: Step, more: Parameters<Drawing['link']>[2] = {}) =>
    drawing.link(idOf(from), idOf(to), more);
  line('draft', 'checks', { tone: 'agent' });
  line('checks', 'approve', { tone: 'person' });
  line('checks', 'reader', { tone: 'agent', label: 'under a standing approval', dashed: true });
  line('checks', 'flagged', { tone: 'refused' });
  line('flagged', 'draft', { tone: 'agent', label: 'written again', dashed: true });
  line('reader', 'leaves', { tone: 'agent', label: 'agrees' });
  line('reader', 'approve', { tone: 'person', label: 'doubts it' });
  line('approve', 'leaves', { tone: 'person', label: 'yes' });
  line('approve', 'sent_back', { tone: 'refused', label: 'sent back' });
  line('sent_back', 'draft', { tone: 'agent', label: 'written again', dashed: true });
  line('leaves', 'live', { label: 'seen' });
}
