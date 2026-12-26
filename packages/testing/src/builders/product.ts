/** Products and what is known of them. Chapter 27 section 5. */
import type { Facts, NameRules, NeverSay, Products } from '@superseo/db';
import type { Build, Given } from './build.ts';

export function buildProduct(build: Build, values: Given<Products, 'org_id'>) {
  const n = build.next();
  return build.row('products', { key: `product-${n}`, name: `Product ${n}`, ...values });
}

export const buildFact = (build: Build, values: Given<Facts, 'org_id'>) =>
  build.row('facts', {
    statement: `Fact ${build.next()}`,
    source_place: 'The README',
    ...(values.state === 'confirmed' || values.state === 'retired' ? { confirmed_at: build.at() } : {}),
    ...(values.state === 'retired' ? { retired_at: build.at() } : {}),
    ...(values.state === 'rejected' ? { rejected_at: build.at(), reject_reason: 'Not true' } : {}),
    ...values,
  });

export const buildNeverSay = (build: Build, values: Given<NeverSay, 'org_id'>) =>
  build.row('never_say', {
    kind: 'phrase',
    value: `never ${build.next()}`,
    ...(values.state === 'confirmed' ? { confirmed_at: build.at() } : {}),
    ...values,
  });

export const buildNameRule = (build: Build, values: Given<NameRules, 'org_id'>) =>
  build.row('name_rules', { kind: 'own_name', spelling: `Name ${build.next()}`, ...values });
