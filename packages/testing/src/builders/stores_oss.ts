/** Store listings, experiments, reviews, captures, assets and install paths: the tables of migration 0080. */
import type {
  Assets,
  CaptureScripts,
  InstallPaths,
  StoreExperiments,
  StoreListings,
  StoreReviews,
} from '@superseo/db';
import type { Build, Given } from './build.ts';

const day = 86_400_000;
const dayOf = (moment: Date | string, daysLater: number): string =>
  new Date(new Date(moment).getTime() + daysLater * day).toISOString().slice(0, 10);

/** A reading of one minute ago. Each call reads a little later than the one before, as the history does. */
export function buildStoreListing(build: Build, values: Given<StoreListings, 'org_id' | 'product_id'>) {
  const read_at = values.read_at ?? build.at(-60_000 + build.next());
  return build.row('store_listings', {
    store: 'app_store',
    locale: 'en-US',
    fields: {},
    read_via: 'api',
    last_checked_at: read_at,
    ...values,
    read_at,
  });
}

/**
 * A planned test of the icon. A later state gets the moments that the table asks of it. A listing has one
 * experiment at a time, so two that wait or run for one product need a locale or a store each.
 */
export function buildStoreExperiment(build: Build, values: Given<StoreExperiments, 'org_id' | 'product_id'>) {
  const state = values.state ?? 'planned';
  const isRead = state === 'read' || state === 'applied';
  const isOver = state === 'ended' || isRead;
  // What has ended began long enough ago that its result may be read.
  const started_at =
    values.started_at ?? (state === 'running' ? build.at() : isOver ? build.at(-15 * day) : null);
  return build.row('store_experiments', {
    store: 'app_store',
    locale: 'en-US',
    element: 'icon',
    ...(started_at === null
      ? {}
      : { started_at, read_after: dayOf(started_at, 14), last_day: dayOf(started_at, 42) }),
    ...(isOver ? { ended_at: build.at() } : {}),
    ...(isRead ? { result_recorded_at: build.at() } : {}),
    ...(state === 'applied' ? { applied_at: build.at() } : {}),
    ...(state === 'stopped' ? { stopped_at: build.at() } : {}),
    ...values,
  });
}

/** A review with a text that the Sorter has not read, until the test gives its `kind`. */
export function buildStoreReview(build: Build, values: Given<StoreReviews, 'org_id' | 'product_id'>) {
  const n = build.next();
  return build.row('store_reviews', {
    store: 'app_store',
    external_review_id: `review-${n}`,
    stars: 5,
    body: `Review ${n}`,
    written_at: build.at(),
    ...(values.kind ? { sorted_at: build.at() } : {}),
    ...values,
  });
}

export function buildCaptureScript(build: Build, values: Given<CaptureScripts, 'org_id' | 'product_id'>) {
  const scene = build.next();
  return build.row('capture_scripts', { scene, name: `Scene ${scene}`, ...values });
}

/**
 * A current asset needs content. Without a `file_id` it is a video that a store takes as a link, and with
 * one it is a screenshot. Either was uploaded with its demo-data statement, and is not checked yet. An asset
 * whose state is `missing` holds nothing.
 */
export function buildAsset(build: Build, values: Given<Assets, 'org_id' | 'product_id'>) {
  const exists = values.state !== 'missing';
  const linked = exists && !values.file_id;
  const made_how = values.made_how !== undefined ? values.made_how : exists ? 'uploaded' : null;
  return build.row('assets', {
    kind: linked ? 'preview_video' : 'screenshot',
    ...(linked ? { video_url: `https://videos.example/demo-${build.next()}` } : {}),
    made_how,
    ...(made_how === 'uploaded' ? { demo_statement_at: build.at() } : {}),
    ...(values.demo_check_result && values.demo_check_result !== 'pending'
      ? { demo_checked_at: build.at() }
      : {}),
    ...values,
  });
}

/** A planned path, with no install line. A path that is live or broken has one, and was tested. */
export function buildInstallPath(build: Build, values: Given<InstallPaths, 'org_id' | 'product_id'>) {
  const name = values.name ?? `package-${build.next()}`;
  const wasTested = values.state === 'live' || values.state === 'broken';
  return build.row('install_paths', {
    kind: 'homebrew_tap',
    ...(wasTested ? { install_line: `brew install ${name}`, last_tested_at: build.at() } : {}),
    ...values,
    name,
  });
}
