/** Which citations are the product's own pages. One test for every answer of the group, so that no two disagree. */
import { sql } from 'kysely';

const plainHost = (host: string) => sql`regexp_replace(lower(${sql.ref(host)}), '^www\\.', '')`;

/** Whether the citation `c` of the answer `j` or `s` is one of the product's own pages. */
export const isOwnCitation = (answer: 'j' | 's') => sql<boolean>`(exists (select from cited_sources o
    where o.org_id = c.org_id and o.product_id = ${sql.ref(`${answer}.product_id`)}
      and (o.id = c.cited_source_id or o.url = c.url) and o.kind = 'own_page')
  or exists (select from product_sources w where w.org_id = c.org_id
    and w.product_id = ${sql.ref(`${answer}.product_id`)} and w.kind = 'site' and w.removed_at is null
    and regexp_replace(lower(split_part(split_part(w.url, '://', 2), '/', 1)), '^www\\.', '') = ${plainHost('c.host')}))`;

/** Whether the answer `s` of `samples` cites one of them. */
export const citesOwnPage = sql<boolean>`exists (select from answer_citations c
  where c.org_id = s.org_id and c.sample_id = s.id and c.sampled_at = s.sampled_at and ${isOwnCitation('s')})`;
