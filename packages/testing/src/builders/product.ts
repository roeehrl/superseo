/** Products and what is known of them. Chapter 27 section 5. */
import type {
  Audiences,
  Facts,
  NameRules,
  NeverSay,
  ProductProfile,
  ProductSources,
  Products,
} from '@superseo/db';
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
    ...(values.state === 'rejected' ? { rejected_at: build.at() } : {}),
    ...values,
  });

export const buildNameRule = (build: Build, values: Given<NameRules, 'org_id'>) =>
  build.row('name_rules', { kind: 'own_name', spelling: `Name ${build.next()}`, ...values });

/** A public site that is not read yet. Another kind gets what names it in place of an address. */
export function buildProductSource(build: Build, values: Given<ProductSources, 'org_id' | 'product_id'>) {
  const n = build.next();
  const kind = values.kind ?? 'site';
  return build.row('product_sources', {
    kind,
    ...(kind === 'site' ? { url: `https://product-${n}.example` } : {}),
    ...(kind === 'repository' ? { repository: `codonic/repository-${n}` } : {}),
    ...(kind === 'store_listing'
      ? { store: 'chrome_web_store', store_item_id: `item-${n}`, storefront: 'us' }
      : {}),
    ...values,
  });
}

/** A proposed version with no open question. A later call gets a higher version, so it is the newer one. */
export const buildProductProfile = (build: Build, values: Given<ProductProfile, 'org_id' | 'product_id'>) =>
  build.row('product_profile', {
    version: build.next(),
    one_line: 'A tool for keeping notes',
    ...(values.state === 'confirmed' ? { confirmed_at: build.at() } : {}),
    ...values,
  });

export const buildAudience = (build: Build, values: Given<Audiences, 'org_id' | 'product_id'>) =>
  build.row('audiences', {
    name: `Audience ${build.next()}`,
    ...(values.state === 'confirmed' ? { confirmed_at: build.at() } : {}),
    ...values,
  });
