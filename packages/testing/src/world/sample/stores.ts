/**
 * The two stores of Pad: its listings with what changed in them, three experiments, the reviews, the places in the
 * search of a store, the pictures and the script that records them. Chapter 11, chapter 27 section 9.
 */

import { buildFile } from '../../builders/mcp_events_platform.ts';
import { buildSample } from '../../builders/measurement.ts';
import { buildProductSource } from '../../builders/product.ts';
import { buildTrackedQuery } from '../../builders/search_answers.ts';
import {
  buildAsset,
  buildCaptureScript,
  buildStoreExperiment,
  buildStoreListing,
  buildStoreReview,
} from '../../builders/stores_oss.ts';
import { fixedId } from '../../ids.ts';
import { codonic, people } from '../index.ts';
import {
  approvals,
  drafts,
  files,
  planItems,
  products,
  runs,
  sources,
  storeExperiments,
  storeListings,
  tasks,
} from './ids.ts';
import type { Kit } from './kit.ts';
import { keyOf, papers, pictures } from './stored.ts';

const org_id = codonic.id;
const own = { org_id, product_id: products.pad } as const;

/** The files of the pictures, which other records name. */
export async function seedFiles(kit: Kit): Promise<void> {
  const { moment } = kit;
  const named = {
    screenshot_ipad: files.screenshot,
    screenshot_phone: fixedId('file', 'screenshot phone'),
    icon: fixedId('file', 'icon'),
    cover: fixedId('file', 'cover'),
    recording: files.video,
    capture: files.capture,
  } as const;
  for (const [name, body] of Object.entries(pictures)) {
    await buildFile(kit, {
      id: named[name as keyof typeof pictures],
      org_id,
      product_id: name === 'capture' ? products.hopsesh : products.pad,
      kind: name === 'capture' ? 'capture' : 'upload',
      state: 'ready',
      name: `${name}.png`,
      r2_key: keyOf('pictures', `${name}.png`),
      content_type: 'image/png',
      size_bytes: body.length,
      ready_at: moment(1, '09:14'),
      ...(name === 'capture' ? {} : { made_by: people.lin.membershipId }),
      created_at: moment(1, '09:14'),
    });
  }
  await buildFile(kit, {
    id: files.trace,
    org_id,
    product_id: products.hopsesh,
    kind: 'trace',
    state: 'ready',
    name: 'The transcript of a trial',
    r2_key: keyOf('traces', 'trial.txt'),
    content_type: 'text/plain; charset=utf-8',
    size_bytes: Buffer.byteLength(papers.trial),
    ready_at: moment(3, '03:40'),
    created_at: moment(3, '03:40'),
  });
  const exported = (key: string, state: string, days: number, values: object) =>
    buildFile(kit, {
      id: fixedId('file', key),
      org_id,
      kind: 'export',
      state,
      name: `${key}.csv`,
      r2_key: keyOf('exports', `${fixedId('file', key)}.csv`),
      made_by: people.dana.membershipId,
      created_at: moment(days, '10:00'),
      ...values,
    });
  await buildFile(kit, {
    id: files.export,
    org_id,
    product_id: products.mrfix,
    kind: 'export',
    state: 'ready',
    name: 'numbers-mrfix-28d.csv',
    holds: { what: 'numbers', rows: 1 },
    r2_key: keyOf('exports', 'numbers.csv'),
    size_bytes: Buffer.byteLength(papers.numbers),
    ready_at: moment(1, '10:01'),
    expires_at: kit.ahead(6, '10:01'),
    made_by: people.dana.membershipId,
    created_at: moment(1, '10:00'),
  });
  await exported('citations', 'preparing', 0, {});
  await exported('leads', 'failed', 3, { failed_reason: 'The export was larger than one file holds' });
  await exported('last-month', 'deleted', 40, {
    size_bytes: 8_800,
    ready_at: moment(40, '10:01'),
    deleted_at: moment(33, '10:01'),
  });
}

const picturesOf = (...names: readonly string[]) =>
  names.map((name) => ({ name, width: 2752, height: 2064 }));

export async function seedStores(kit: Kit): Promise<void> {
  const { moment, day } = kit;
  const apple = {
    name: 'Pad: Pen Tablet for Mac & PC',
    subtitle: 'Use iPad as a drawing tablet',
    keywords:
      'drawing,tablet,pen,graphics,stylus,pencil,sketch,art,paint,mirror,second,screen,windows,display,tilt',
    description:
      'Draw on your iPad and see it on your computer, with the pressure and the tilt of your pen. Pad works over Wi-Fi and over a cable, with Mac and Windows. There is no account and nothing to buy.',
    promotional_text: 'New in 2.4: a softer start for the pressure curve.',
    screenshots: picturesOf(
      'Draw with pressure',
      'Pair in one step',
      'Tilt for shading',
      'Shortcuts',
      'Mac, Windows',
    ),
    whats_new: 'A pressure curve editor, and a steady mode for weak Wi-Fi.',
  };
  const play = {
    name: 'Pad: Drawing Tablet for PC',
    short_description: 'Use your tablet as a drawing tablet for your computer.',
    full_description:
      'Pad makes a pen tablet of the tablet you have. Draw with pressure in the painting app on your computer. It works over Wi-Fi and USB.',
    screenshots: picturesOf('Draw with pressure', 'Pair in one step', 'Shortcuts', 'Mac, Windows'),
    feature_graphic: [{ name: 'Feature graphic', width: 1024, height: 500 }],
  };
  const listing = (
    id: string | null,
    store: 'app_store' | 'google_play',
    fields: object,
    days: number,
    locale = 'en-US',
  ) =>
    buildStoreListing(kit, {
      ...own,
      ...(id === null ? {} : { id }),
      product_source_id: store === 'app_store' ? sources.pad_app_store : sources.pad_play,
      store,
      locale,
      fields: fields as never,
      read_at: moment(days, '04:10'),
      last_checked_at: moment(0, '04:10'),
      created_at: moment(days, '04:10'),
    });
  await listing(null, 'app_store', { ...apple, subtitle: 'Draw on iPad, paint on Mac' }, 60);
  await listing(storeListings.app_store, 'app_store', apple, 30);
  await listing(null, 'google_play', { ...play, name: 'Pad: Tablet for PC' }, 44);
  await listing(storeListings.play, 'google_play', play, 15);
  await listing(
    storeListings.play_de,
    'google_play',
    { ...play, short_description: 'Dein Tablet als Zeichentablett für den Computer.' },
    15,
    'de-DE',
  );

  const assets = await seedAssets(kit);
  const experiment = {
    ...own,
    product_source_id: sources.pad_play,
    store: 'google_play',
    size_that_matters: 'Two points more of the visitors install',
    confidence_level: '95.00',
    created_by: people.lin.membershipId,
  } as const;
  await buildStoreExperiment(kit, {
    ...experiment,
    id: storeExperiments.icon,
    element: 'icon',
    variants: [
      { name: 'A pen on glass', note: 'The old one shows a hand', asset_ids: [assets.icon] },
    ] as never,
    state: 'read',
    planned_start_on: day(52),
    started_at: moment(52, '00:10'),
    read_after: day(38),
    last_day: day(10),
    ended_at: moment(30, '06:40'),
    result_recorded_at: moment(30, '06:40'),
    result_recorded_by: people.lin.membershipId,
    result: {
      verdict: 'no difference shown',
      words: 'Your variant performed about the same as your current listing.',
      figures_until: day(31),
      current: { visitors: 611, installs: 70 },
      variant: { visitors: 604, installs: 72 },
      difference_percent: { low: -14.2, high: 19.8 },
    },
    created_at: moment(54, '10:00'),
  });
  await buildStoreExperiment(kit, {
    ...experiment,
    id: storeExperiments.screenshots,
    element: 'screenshots',
    variants: [
      {
        name: 'The new first two',
        note: 'It opens on a pen that draws on the screen of the PC',
        asset_ids: [assets.pressure, assets.pair],
      },
    ] as never,
    state: 'running',
    planned_start_on: day(11),
    started_at: moment(11, '00:05'),
    read_after: day(-3),
    last_day: day(-31),
    task_id: tasks.pad_experiment_a,
    created_at: moment(14, '10:00'),
  });
  await buildStoreExperiment(kit, {
    ...experiment,
    id: storeExperiments.short_description,
    element: 'description',
    variants: [
      { name: 'B', field: 'short_description', draft_id: drafts.play_experiment_b, asset_ids: [] },
    ] as never,
    // It waits for its yes, and for the end of the one that runs: a listing has one at a time.
    state: 'planned',
    planned_start_on: day(-6),
    plan_item_id: planItems.pad_experiment,
    task_id: tasks.pad_experiment_b,
    start_approval_id: approvals.play_experiment_b,
    created_at: moment(0, '04:50'),
  });
  await seedReviews(kit);
  await seedTerms(kit);
}

async function seedAssets(kit: Kit): Promise<Record<'icon' | 'pressure' | 'pair', string>> {
  const { moment } = kit;
  const scene = async (n: number, name: string, steps: readonly string[], seconds: number) => {
    const id = fixedId('capture_script', name);
    await buildCaptureScript(kit, {
      ...own,
      id,
      scene: n,
      name,
      steps: steps.map((text, at) => ({
        text,
        ...(at === steps.length - 1 ? { still: true } : {}),
      })) as never,
      sizes: [
        {
          kind: 'screenshot',
          store: 'app_store',
          store_size: 'iPad 13-inch',
          width_px: 2752,
          height_px: 2064,
        },
        {
          kind: 'screenshot',
          store: 'google_play',
          store_size: '10-inch tablet',
          width_px: 2560,
          height_px: 1440,
        },
      ] as never,
      languages: ['en-US'],
      duration_seconds: seconds,
      demo_source_id: sources.pad_demo,
      last_run_at: moment(15, '11:00'),
      updated_by: people.lin.membershipId,
      created_at: moment(54, '10:00'),
    });
    return id;
  };
  await buildProductSource(kit, {
    ...own,
    id: sources.pad_demo,
    kind: 'site',
    url: 'https://demo.pad.codonic.dev',
    is_demo: true,
    read_state: 'read',
    read_route: 'fetch',
    last_read_at: moment(15, '10:40'),
    read_count: 1,
    learned: { pages: 1 },
    added_by: people.lin.membershipId,
    created_at: moment(55, '10:00'),
  });
  const pressure = await scene(
    1,
    'Draw with pressure',
    ['Load “Still life with pears”', 'Draw one line, thin to thick'],
    34,
  );
  const pair = await scene(
    2,
    'Pair in one step',
    ['Open Pad on the tablet', 'The tablet finds the computer'],
    22,
  );
  await scene(3, 'Tilt for shading', ['Shade the side of the pear with the pen held flat'], 40);
  await scene(4, 'Shortcuts on the edge', ['Undo a stroke', 'Change the size of the brush'], 31);

  const make = async (name: string, values: Partial<Parameters<typeof buildAsset>[1]>) => {
    const id = fixedId('asset', `${values.store ?? 'press'} ${name}`);
    const isThere = values.state !== 'missing';
    await buildAsset(kit, {
      ...own,
      id,
      kind: 'screenshot',
      name,
      ...(isThere
        ? {
            file_id: files.screenshot,
            made_how: 'captured',
            captured_by_run_id: runs.operator_store_search,
            demo_check_result: 'pass',
            demo_checked_at: moment(15, '11:30'),
            shows_version: '2.4',
          }
        : { made_how: null }),
      created_at: moment(isThere ? 15 : 9, '11:20'),
      ...values,
    });
    return id;
  };
  const ipad = {
    store: 'app_store',
    store_size: 'iPad 13-inch',
    locale: 'en-US',
    width_px: 2752,
    height_px: 2064,
    source_id: sources.pad_app_store,
  } as const;
  const tablet = {
    store: 'google_play',
    store_size: '10-inch tablet',
    locale: 'en-US',
    width_px: 2560,
    height_px: 1440,
    source_id: sources.pad_play,
  } as const;
  const listed = (name: string) => ({ where_used: [{ kind: 'listing', name }] as never });
  for (const [n, name] of [
    'Draw with pressure',
    'Pair in one step',
    'Tilt for shading',
    'Shortcuts',
    'Mac and Windows',
  ].entries()) {
    await make(name, {
      ...ipad,
      ...listed('App Store product page'),
      place: n + 1,
      capture_script_id: n === 0 ? pressure : n === 1 ? pair : null,
      ...(n > 2
        ? { state: 'needs_update', state_reason: 'It shows the toolbar of Pad 2.3', shows_version: '2.3' }
        : {}),
    });
  }
  const ids = {
    pressure: await make('Draw with pressure', {
      ...tablet,
      ...listed('Google Play listing'),
      place: 1,
      capture_script_id: pressure,
    }),
    pair: await make('Pair in one step', {
      ...tablet,
      ...listed('Google Play listing'),
      place: 2,
      capture_script_id: pair,
    }),
    icon: await make('Icon', {
      kind: 'icon',
      store: 'google_play',
      file_id: fixedId('file', 'icon'),
      width_px: 512,
      height_px: 512,
      made_how: 'uploaded',
      demo_statement_by: people.lin.membershipId,
      demo_statement_at: moment(54, '10:00'),
      ...listed('Google Play listing'),
    }),
  };
  await make('Phone, pairing', {
    ...tablet,
    store_size: 'Phone',
    width_px: 1080,
    height_px: 1920,
    file_id: fixedId('file', 'screenshot phone'),
    place: 1,
  });
  await make('Feature graphic', {
    kind: 'feature_graphic',
    store: 'google_play',
    file_id: fixedId('file', 'cover'),
    width_px: 1024,
    height_px: 500,
  });
  await make('Promo video', {
    kind: 'preview_video',
    store: 'google_play',
    file_id: null,
    video_url: 'https://www.youtube.com/watch?v=pad-pears',
    duration_seconds: 41,
    made_how: 'uploaded',
    demo_statement_by: people.lin.membershipId,
    demo_statement_at: moment(15, '12:00'),
  });
  await make('Product shots', {
    kind: 'press_kit',
    state: 'needs_update',
    state_reason: 'They were made from the pictures of Pad 2.3',
    shows_version: '2.3',
    file_id: fixedId('file', 'cover'),
  });
  await make('A new drawing', {
    ...ipad,
    place: 6,
    demo_check_result: 'fail',
    demo_checked_at: moment(2, '12:00'),
  });
  await make('Waits for its check', {
    ...ipad,
    place: 7,
    demo_check_result: 'pending',
    demo_checked_at: null,
  });
  await make('iPad as a pen tablet for Windows', {
    ...ipad,
    store_size: 'Custom page',
    state: 'missing',
    state_reason: 'It is on the plan, and nothing is recorded yet',
  });
  await make('Short vertical video', {
    kind: 'preview_video',
    store: 'google_play',
    state: 'missing',
    state_reason: 'It waits for the end of the experiment',
  });
  return ids;
}

/** The reviews that the examples of the standing approval for reviews answer. */
const answered = {
  'play review_one': drafts.review_one,
  'play review_two': drafts.review_two,
  'play review_three': drafts.review_three,
} as const;

async function seedReviews(kit: Kit): Promise<void> {
  const { moment } = kit;
  const reviews = [
    [
      'play praise',
      'google_play',
      5,
      'Pressure with my S Pen just works. My daughter took it over.',
      'praise',
      1,
      'Thank you. If you draw large: the curve editor has a softer start for that.',
    ],
    [
      'play lag',
      'google_play',
      4,
      'Good, but it lags on the Wi-Fi of the school.',
      'fault',
      4,
      'Thank you. The lag you see goes away on a 5 GHz network.',
    ],
    [
      'play wifi',
      'google_play',
      2,
      'Pressure drops out over wifi on my tab. Over USB it’s fine.',
      'fault',
      4,
      null,
    ],
    ['play connect', 'google_play', 1, 'Won’t connect to my laptop at all.', 'fault', 2, null],
    [
      'play left',
      'google_play',
      4,
      'Please add a layout for left-handed people.',
      'request',
      7,
      'Thank you. Turn the tablet: the shortcuts follow.',
    ],
    [
      'apple tilt',
      'app_store',
      3,
      'Works great with Pencil on my Mac. Tilt does nothing in my painting app.',
      'fault',
      6,
      null,
    ],
    ['apple price', 'app_store', 5, 'I looked for what it costs. Nothing? Nothing!', 'praise', 9, null],
    ['apple question', 'app_store', 4, 'Does it work with two screens?', 'question', 11, null],
    ['apple other', 'app_store', 2, 'My parcel never came.', 'not_about_product', 13, null],
    [
      'play review_one',
      'google_play',
      4,
      'Drawing works. It lags in the evening. Is that my Wi-Fi?',
      'question',
      11,
      'Thank you. The lag you see goes away on a 5 GHz network.',
    ],
    [
      'play review_two',
      'google_play',
      5,
      'A friend who draws showed me this. I use it every day now.',
      'praise',
      12,
      'Thank you. A friend who draws is the best place to tell it.',
    ],
    [
      'play review_three',
      'google_play',
      5,
      'Great with my pen. Where did the undo shortcut go?',
      'question',
      13,
      'Thank you. The shortcut you miss is under the pen icon.',
    ],
    ['apple new', 'app_store', 5, 'Bought a cheap pen for it. Good evening of drawing.', null, 0, null],
  ] as const;
  for (const [key, store, stars, body, kind, days, reply] of reviews) {
    const written_at = moment(days, '07:40');
    await buildStoreReview(kit, {
      ...own,
      id: fixedId('store_review', key),
      product_source_id: store === 'app_store' ? sources.pad_app_store : sources.pad_play,
      store,
      external_review_id: key.replace(' ', '-'),
      stars,
      body,
      kind,
      ...(kind === null ? {} : { sorted_at: written_at, hostile: false }),
      territory: 'US',
      language: 'en',
      app_version: '2.4',
      written_at,
      last_seen_at: moment(0, '06:00'),
      ...(reply === null
        ? {}
        : { store_reply_text: reply, store_replied_at: new Date(written_at.getTime() + 27_000_000) }),
      ...(key === 'play praise' ? { task_id: tasks.pad_reviews, draft_id: drafts.play_review_reply } : {}),
      ...(key in answered ? { draft_id: answered[key as keyof typeof answered] } : {}),
      created_at: written_at,
    });
  }
}

/** The places of Pad in the search of a store: eight readings a term on one day of the week. */
async function seedTerms(kit: Kit): Promise<void> {
  const setting = { country: 'US', language: 'en-US', device: 'tablet' };
  const terms = [
    ['use ipad as drawing tablet for pc', 'app_store', [7, 6, 4]],
    ['ipad pen tablet for mac', 'app_store', [7, 8, 7]],
    ['drawing tablet app', 'app_store', [19, 20, 23]],
    ['android tablet as drawing tablet for pc', 'google_play', [5, 4, 3]],
    ['pen tablet app', 'google_play', [12, 11, 9]],
  ] as const;
  for (const [text, engine, weeks] of terms) {
    const id = fixedId('tracked_query', text);
    await buildTrackedQuery(kit, {
      ...own,
      id,
      text,
      engine,
      setting,
      source_id: engine === 'app_store' ? sources.pad_app_store : sources.pad_play,
      added_by: people.lin.membershipId,
      created_at: kit.moment(28, '10:00'),
    });
    for (const [week, place] of weeks.entries()) {
      for (let run = 0; run < 8; run += 1) {
        const at = kit.moment(17 - week * 7, `09:${10 + run * 5}`);
        const position = Math.max(place + ((run * 3) % 5) - 2, 1);
        await buildSample(kit.later, {
          ...own,
          kind: 'store_rank',
          tracked_query_id: id,
          engine,
          setting: { ...setting, depth: 40 },
          state: 'ok',
          sampled_at: at,
          asked_at: at,
          created_at: at,
          in_top10: position <= 10,
          position,
          confirmed: true,
          duration_ms: 6_100,
          cost_micros: 1_100,
        });
      }
    }
  }
}
