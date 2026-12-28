/**
 * The products, what was read of them, what may be said, and for whom. Chapter 27 section 5, and the screens
 * ProductProfile and Products of chapter 18a.
 */
import { buildFile } from '../../builders/mcp_events_platform.ts';
import {
  buildAudience,
  buildFact,
  buildNameRule,
  buildNeverSay,
  buildProduct,
  buildProductProfile,
  buildProductSource,
} from '../../builders/product.ts';
import { codonic, people } from '../index.ts';
import { audiences, facts, files, products, sources } from './ids.ts';
import { type Kit, list } from './kit.ts';

const org_id = codonic.id;
const dana = people.dana.membershipId;
const omar = people.omar.membershipId;
const lin = people.lin.membershipId;

/** A place where a line of the profile was read. */
const from = (...places: readonly (readonly [string, string | null])[]) =>
  list(places.map(([source_id, place]) => ({ source_id, place })));

export async function seedProducts(kit: Kit): Promise<void> {
  const { moment } = kit;
  await buildProduct(kit, {
    id: products.mrfix,
    org_id,
    key: 'mrfix',
    name: 'MrFix',
    type: 'business_platform',
    languages: ['en', 'he'],
    state: 'planned',
    state_changed_at: moment(88, '15:20'),
    weekly_minutes: 60,
    sample_day: 'monday',
    created_by: dana,
    created_at: moment(90, '09:12'),
  });
  await buildProduct(kit, {
    id: products.pad,
    org_id,
    key: 'pad',
    name: 'Pad',
    type: 'store_app',
    languages: ['en', 'de', 'ja'],
    state: 'planned',
    state_changed_at: moment(68, '16:05'),
    weekly_minutes: 45,
    sample_day: 'monday',
    created_by: dana,
    created_at: moment(70, '10:30'),
  });
  await buildProduct(kit, {
    id: products.hopsesh,
    org_id,
    key: 'hopsesh',
    name: 'hopsesh',
    type: 'open_source',
    languages: ['en'],
    state: 'planned',
    state_changed_at: moment(28, '11:40'),
    weekly_minutes: 30,
    sample_day: 'tuesday',
    created_by: lin,
    created_at: moment(29, '08:45'),
  });
  await buildProduct(kit, {
    id: products.tabkeeper,
    org_id,
    key: 'tabkeeper',
    name: 'Tabkeeper',
    type: 'browser_extension',
    languages: ['en'],
    state: 'archived',
    state_reason: 'Codonic stopped working on it. Its records stay.',
    state_changed_at: moment(21, '14:00'),
    paused: true,
    paused_at: moment(21, '14:00'),
    paused_by: dana,
    created_by: omar,
    // After the three at work: a product keeps the colour of its place by creation.
    created_at: moment(28, '12:00'),
  });
  await seedSources(kit);
  await seedFacts(kit);
  await seedNeverSay(kit);
  await seedAudiences(kit);
  await seedProfiles(kit);
}

async function seedSources(kit: Kit): Promise<void> {
  const { moment } = kit;
  const upload = (id: string, name: string, size_bytes: number, made_by: string, days: number) =>
    buildFile(kit, {
      id,
      org_id,
      product_id: products.mrfix,
      kind: 'upload',
      state: 'ready',
      name,
      r2_key: `org/${org_id}/uploads/${id}.pdf`,
      content_type: 'application/pdf',
      size_bytes,
      made_by,
      created_at: moment(days, '09:10'),
      ready_at: moment(days, '09:11'),
    });
  await upload(files.one_pager, 'MrFix one-pager.pdf', 412_000, dana, 90);
  await upload(files.deck, 'Sales deck, autumn 2026.pdf', 3_800_000, omar, 71);
  const read = (count: number, learned: Record<string, number>, days = 0) => ({
    read_state: 'read',
    read_route: 'fetch',
    last_read_at: moment(days, '03:10'),
    read_count: count,
    learned,
  });
  const mrfix = { org_id, product_id: products.mrfix, added_by: dana, created_at: moment(90, '09:14') };
  await buildProductSource(kit, {
    ...mrfix,
    id: sources.mrfix_site,
    kind: 'site',
    url: 'https://mrfix.codonic.dev',
    ...read(42, { pages: 42 }),
  });
  await buildProductSource(kit, {
    ...mrfix,
    id: sources.mrfix_docs,
    kind: 'site',
    url: 'https://mrfix.codonic.dev/docs',
    ...read(68, { pages: 68 }),
  });
  await buildProductSource(kit, {
    ...mrfix,
    id: sources.mrfix_changelog,
    kind: 'site',
    url: 'https://mrfix.codonic.dev/changelog',
    ...read(31, { entries: 31 }),
  });
  await buildProductSource(kit, {
    ...mrfix,
    id: sources.mrfix_repository,
    kind: 'repository',
    url: 'https://github.com/codonic/mrfix',
    repository: 'codonic/mrfix',
    pr_paths: ['site/', 'docs/'],
    pr_base_branch: 'main',
    ...read(212, { files: 212 }, 3),
    read_route: 'github_app',
  });
  await buildProductSource(kit, {
    ...mrfix,
    id: sources.mrfix_one_pager,
    kind: 'documents',
    file_id: files.one_pager,
    ...read(2, { pages: 2 }, 90),
  });
  await buildProductSource(kit, {
    ...mrfix,
    id: sources.mrfix_deck,
    kind: 'documents',
    file_id: files.deck,
    added_by: omar,
    created_at: moment(71, '13:00'),
    ...read(18, { pages: 18 }, 71),
  });

  const pad = { org_id, product_id: products.pad, added_by: dana, created_at: moment(70, '10:32') };
  await buildProductSource(kit, {
    ...pad,
    id: sources.pad_site,
    kind: 'site',
    url: 'https://pad.codonic.dev',
    ...read(14, { pages: 14 }),
  });
  await buildProductSource(kit, {
    ...pad,
    id: sources.pad_app_store,
    kind: 'store_listing',
    url: 'https://apps.apple.com/us/app/pad/id6480012345',
    store: 'app_store',
    store_item_id: '6480012345',
    storefront: 'us',
    ...read(1, { listings: 1, reviews: 38 }),
    read_route: 'api',
  });
  await buildProductSource(kit, {
    ...pad,
    id: sources.pad_play,
    kind: 'store_listing',
    url: 'https://play.google.com/store/apps/details?id=dev.codonic.pad',
    store: 'google_play',
    store_item_id: 'dev.codonic.pad',
    storefront: 'us',
    ...read(1, { listings: 1, reviews: 27 }),
    read_route: 'api',
  });

  const hopsesh = { org_id, product_id: products.hopsesh, added_by: lin, created_at: moment(29, '08:46') };
  await buildProductSource(kit, {
    ...hopsesh,
    id: sources.hopsesh_repository,
    kind: 'repository',
    url: 'https://github.com/codonic/hopsesh',
    repository: 'codonic/hopsesh',
    pr_paths: ['README.md', 'docs/'],
    pr_base_branch: 'main',
    ...read(96, { files: 96 }),
    read_route: 'github_app',
  });
  await buildProductSource(kit, {
    ...hopsesh,
    id: sources.hopsesh_site,
    kind: 'site',
    url: 'https://hopsesh.codonic.dev',
    read_state: 'failed',
    read_route: 'fetch',
    read_error: 'The page answered with the status 503 three times.',
    last_read_at: moment(1, '03:10'),
    read_count: 6,
    learned: { pages: 6 },
  });
  await buildProductSource(kit, {
    org_id,
    product_id: products.tabkeeper,
    id: sources.tabkeeper_store,
    kind: 'store_listing',
    url: 'https://chromewebstore.google.com/detail/tabkeeper/abcdefghijklmnopabcdefghijklmnop',
    store: 'chrome_web_store',
    store_item_id: 'abcdefghijklmnopabcdefghijklmnop',
    storefront: 'us',
    added_by: omar,
    created_at: moment(28, '12:01'),
    ...read(1, { listings: 1 }, 22),
    read_route: 'browser',
  });
}

/** `[key, statement, source, place, who confirmed it, days ago]`, in the order of the fact sheet. */
const mrfixFacts = [
  [
    'reviews_a_set',
    'MrFix reviews a plan set and returns findings that a reviewer accepts or returns.',
    'mrfix_site',
    '/how-it-works',
    dana,
    90,
  ],
  [
    'reads_pdf',
    'It reads plan sets as PDF, up to 400 sheets in one set.',
    'mrfix_docs',
    '/docs/formats',
    dana,
    90,
  ],
  [
    'finding_links',
    'Each finding links to the sheet and the region it is about.',
    'mrfix_docs',
    '/docs/findings',
    lin,
    53,
  ],
  [
    'checks_across',
    'It checks the sheet index, tags, cross-references and revision dates across the whole set.',
    'mrfix_docs',
    '/docs/checks',
    lin,
    53,
  ],
  [
    'takes_12_minutes',
    'A first review of a 40-sheet set takes about 12 minutes.',
    'mrfix_docs',
    '/docs/review-times',
    dana,
    41,
  ],
  [
    'two_languages',
    'The app and its findings are in English and Hebrew.',
    'mrfix_site',
    '/languages',
    dana,
    90,
  ],
  ['try_one_project', 'A studio can try it on one project before paying.', 'mrfix_site', '/start', dana, 40],
  ['no_training', 'Uploaded plans are not used to train models.', 'mrfix_site', '/security', omar, 71],
  ['stored_in_eu', 'Plans and findings are stored in the EU.', 'mrfix_site', '/security', omar, 71],
  ['exports', 'Findings export as a PDF report and as a spreadsheet.', 'mrfix_docs', '/docs/export', lin, 53],
  ['made_by', 'MrFix is made by Codonic.', null, 'Organization profile', dana, 90],
  [
    'studios_3_to_20',
    'It is built for studios of 3 to 20 people.',
    'mrfix_one_pager',
    'MrFix one-pager.pdf, page 1',
    dana,
    90,
  ],
] as const;

async function seedFacts(kit: Kit): Promise<void> {
  const { moment } = kit;
  let minute = 20;
  for (const [key, statement, source, place, by, days] of mrfixFacts) {
    minute += 1;
    await buildFact(kit, {
      id: facts[key],
      org_id,
      product_id: products.mrfix,
      statement,
      source_id: source === null ? null : sources[source],
      source_url:
        source === null || source === 'mrfix_one_pager' ? null : `https://mrfix.codonic.dev${place}`,
      source_place: place,
      state: 'confirmed',
      created_at: moment(days, `09:${minute}`),
      confirmed_at: moment(days, `10:${minute}`),
      confirmed_by: by,
      ...(key === 'takes_12_minutes' ? { source_changed_at: moment(6, '03:12') } : {}),
    });
  }
  await buildFact(kit, {
    id: facts.clashes,
    org_id,
    product_id: products.mrfix,
    statement: 'MrFix finds clashes between structural and MEP sheets.',
    source_id: sources.mrfix_changelog,
    source_url: 'https://mrfix.codonic.dev/changelog',
    source_place: 'Entry of version 0.14',
    state: 'proposed',
    created_at: moment(6, '03:14'),
  });
  await buildFact(kit, {
    id: facts.price,
    org_id,
    product_id: products.mrfix,
    statement: 'Pricing is on request.',
    source_place: 'Your answer in a chat',
    state: 'proposed',
    created_at: moment(0, '08:44'),
  });
  await buildFact(kit, {
    id: facts.reads_dwg,
    org_id,
    product_id: products.mrfix,
    statement: 'MrFix reads DWG files.',
    source_id: sources.mrfix_deck,
    source_place: 'Sales deck, autumn 2026.pdf, slide 11',
    state: 'rejected',
    created_at: moment(71, '13:05'),
    rejected_at: moment(71, '16:40'),
    rejected_by: dana,
    reject_reason: 'It reads PDF only. The deck shows a plan, not the product.',
  });
  await buildFact(kit, {
    id: facts.old_languages,
    org_id,
    product_id: products.mrfix,
    statement: 'The app is in English.',
    source_id: sources.mrfix_site,
    source_url: 'https://mrfix.codonic.dev/languages',
    source_place: '/languages',
    state: 'retired',
    created_at: moment(90, '09:20'),
    confirmed_at: moment(90, '10:00'),
    confirmed_by: dana,
    retired_at: moment(89, '11:00'),
    retired_by: dana,
  });

  const more = [
    [
      'pad_pressure',
      products.pad,
      'Pad sends pen pressure and tilt from an iPad or an Android tablet to a Mac or PC.',
      'pad_site',
      '/how',
      dana,
      69,
    ],
    [
      'pad_both_stores',
      products.pad,
      'Pad is on the App Store and on Google Play.',
      'pad_app_store',
      'The listing',
      dana,
      69,
    ],
    [
      'pad_latency',
      products.pad,
      'Over a cable, a stroke shows on the computer in less than 20 milliseconds.',
      'pad_site',
      '/latency',
      omar,
      60,
    ],
    ['pad_no_account', products.pad, 'Pad needs no account.', 'pad_site', '/privacy', dana, 69],
    [
      'hopsesh_agents',
      products.hopsesh,
      'hopsesh continues a coding-agent session on another machine or in another agent.',
      'hopsesh_repository',
      'README.md:3',
      lin,
      28,
    ],
    [
      'hopsesh_licence',
      products.hopsesh,
      'hopsesh is under the MIT licence.',
      'hopsesh_repository',
      'LICENSE:1',
      lin,
      28,
    ],
    [
      'hopsesh_local',
      products.hopsesh,
      'Sessions stay on your own machines. Nothing is sent to a server of ours.',
      'hopsesh_repository',
      'README.md:41',
      lin,
      28,
    ],
  ] as const;
  for (const [key, product_id, statement, source, source_place, by, days] of more) {
    await buildFact(kit, {
      id: facts[key],
      org_id,
      product_id,
      statement,
      source_id: sources[source],
      source_place,
      state: 'confirmed',
      created_at: moment(days + 1, '09:40'),
      confirmed_at: moment(days, '10:10'),
      confirmed_by: by,
    });
  }
}

async function seedNeverSay(kit: Kit): Promise<void> {
  const { moment } = kit;
  const entries = [
    ['phrase', 'certified by any authority', 'MrFix holds no approval from a planning or building authority'],
    ['topic', 'guarantees a permit', 'The outcome is not ours to promise'],
    ['phrase', 'replaces the reviewer', 'A reviewer accepts or returns every finding'],
    ['phrase', 'never misses', 'No measured rate is on the fact sheet'],
    [
      'topic',
      'a price, a discount or the word free',
      'No price is on the fact sheet. Lifts when you confirm one',
    ],
    ['name', 'the name of a customer', 'No written permission is on file for any studio'],
    ['phrase', 'number one', 'A rank we gave ourselves'],
  ] as const;
  for (const [n, [kind, value, reason]] of entries.entries()) {
    await buildNeverSay(kit, {
      org_id,
      product_id: products.mrfix,
      kind,
      value,
      reason,
      state: 'confirmed',
      created_at: moment(88 - n, '11:00'),
      confirmed_at: moment(88 - n, '11:00'),
      confirmed_by: n % 3 === 2 ? omar : dana,
    });
  }
  await buildNeverSay(kit, {
    org_id,
    product_id: products.pad,
    kind: 'claim',
    value: 'works with every drawing app',
    reason: 'Two apps ignore pen pressure from a tablet',
    state: 'confirmed',
    created_at: moment(66, '12:00'),
    confirmed_at: moment(66, '12:00'),
    confirmed_by: dana,
  });
  await buildNeverSay(kit, {
    org_id,
    product_id: products.hopsesh,
    kind: 'phrase',
    value: 'official integration',
    reason: 'No maker of an agent has endorsed it',
    created_at: moment(4, '12:30'),
  });
  await buildNeverSay(kit, {
    org_id,
    product_id: null,
    kind: 'phrase',
    value: 'revolutionary',
    reason: 'Codonic does not talk like this',
    state: 'confirmed',
    created_at: moment(89, '12:00'),
    confirmed_at: moment(89, '12:00'),
    confirmed_by: dana,
  });
  await buildNeverSay(kit, {
    org_id,
    product_id: products.mrfix,
    kind: 'topic',
    value: 'opening hours of the office',
    reason: 'Read in a reply and not ours to decide',
    state: 'rejected',
    from_outside: true,
    created_at: moment(7, '12:00'),
    rejected_at: moment(7, '15:00'),
    rejected_by: dana,
  });
  const names = [
    [products.mrfix, 'own_name', 'MrFix'],
    [products.pad, 'own_name', 'Pad'],
    [products.hopsesh, 'own_name', 'hopsesh'],
    [null, 'own_name', 'Codonic'],
    [products.mrfix, 'other_product', 'Sheetwise'],
    [products.mrfix, 'other_product', 'Draftline'],
    [products.mrfix, 'other_product', 'Clashboard'],
    [products.pad, 'other_product', 'Inkbridge'],
    [products.pad, 'other_product', 'TabDraw'],
  ] as const;
  for (const [product_id, kind, spelling] of names) {
    await buildNameRule(kit, { org_id, product_id, kind, spelling, set_by: dana, set_at: moment(87) });
  }
}

async function seedAudiences(kit: Kit): Promise<void> {
  const { moment } = kit;
  const confirmed = (days: number, by: string) => ({
    state: 'confirmed',
    created_at: moment(days, '14:00'),
    proposed_at: moment(days, '14:00'),
    confirmed_at: moment(days, '15:10'),
    confirmed_by: by,
  });
  await buildAudience(kit, {
    id: audiences.small_studios,
    org_id,
    product_id: products.mrfix,
    name: 'Small studios of 3 to 20 people',
    description:
      'The partner who signs the set is often the one who checks it, late, the night before it goes out.',
    traits: ['architecture studio', '3 to 20 people', 'submits plan sets itself'],
    roles: ['partner', 'project architect'],
    disqualifiers: ['interior design only'],
    signals: ['a deadline of a competition', 'hiring a project architect'],
    written_from: from([sources.mrfix_one_pager, 'page 1'], [sources.mrfix_site, '/who']),
    ...confirmed(88, dana),
  });
  await buildAudience(kit, {
    id: audiences.qa_leads,
    org_id,
    product_id: products.mrfix,
    name: 'QA leads',
    description:
      'The named checker in a larger studio. Compares tools, reads review pages, asks an AI assistant for a shortlist.',
    traits: ['studio of more than 20 people', 'a named checker'],
    roles: ['QA lead', 'BIM manager'],
    disqualifiers: [],
    signals: ['a public tender for software'],
    written_from: from([sources.mrfix_site, '/who']),
    ...confirmed(88, dana),
  });
  await buildAudience(kit, {
    id: audiences.consultancies,
    org_id,
    product_id: products.mrfix,
    name: 'Engineering consultancies',
    description:
      'Structural and MEP offices that receive an architect’s set and have to find what does not agree with their own.',
    traits: ['structural or MEP office'],
    roles: ['lead engineer'],
    disqualifiers: ['software reseller'],
    signals: ['a clash named in a public report'],
    written_from: from([sources.mrfix_changelog, 'Entry of version 0.14']),
    ...confirmed(40, omar),
  });
  await buildAudience(kit, {
    id: audiences.nordic_studios,
    org_id,
    product_id: products.mrfix,
    name: 'Nordic studios of 3 to 20 people',
    description:
      'Studios in Norway, Sweden, Denmark and Finland that take a set through the municipal application themselves.',
    traits: ['architecture studio', '3 to 20 people', 'Norway, Sweden, Denmark or Finland'],
    roles: ['partner', 'project architect'],
    disqualifiers: ['a customer', 'was written to before'],
    signals: ['a project in the permit phase'],
    written_from: from([sources.mrfix_site, '/who']),
    ...confirmed(50, dana),
  });
  await buildAudience(kit, {
    id: audiences.artists,
    org_id,
    product_id: products.pad,
    name: 'Artists without a pen display',
    description: 'They draw on a tablet already, and want their pen in the desktop app they work in.',
    traits: ['owns an iPad or an Android tablet with a pen', 'draws on a Mac or PC'],
    roles: ['illustrator', 'student'],
    disqualifiers: ['owns a pen display'],
    signals: ['asks for a cheap pen tablet'],
    written_from: from([sources.pad_site, '/']),
    ...confirmed(68, dana),
  });
  await buildAudience(kit, {
    id: audiences.teachers,
    org_id,
    product_id: products.pad,
    name: 'Teachers who draw while they explain',
    description: 'They write on a tablet in front of a class or a call.',
    traits: ['teaches with a computer'],
    roles: ['teacher', 'tutor'],
    written_from: from([sources.pad_play, 'Reviews']),
    state: 'proposed',
    created_at: moment(1, '06:20'),
    proposed_at: moment(1, '06:20'),
    answer_by: kit.ahead(1, '06:20'),
    default_action: 'accept',
  });
  await buildAudience(kit, {
    id: audiences.agent_users,
    org_id,
    product_id: products.hopsesh,
    name: 'People who work with coding agents on two machines',
    description: 'They start on a laptop and want to go on at a desk, or in another agent.',
    traits: ['uses a coding agent daily', 'more than one machine'],
    roles: ['developer'],
    signals: ['asks how to move a session'],
    written_from: from([sources.hopsesh_repository, 'README.md:9']),
    ...confirmed(28, lin),
  });
}

async function seedProfiles(kit: Kit): Promise<void> {
  const { moment } = kit;
  const quote = (text: string, place: string, days: number) => ({
    quote: text,
    from: 'site',
    source: place,
    read_at: moment(days, '03:10').toISOString(),
  });
  const claims = [
    {
      claim: 'A person decides every finding',
      source_id: sources.mrfix_site,
      place: '/how-it-works',
      evidence: quote(
        'You accept a finding or you return it. MrFix never signs off a set.',
        'https://mrfix.codonic.dev/how-it-works',
        0,
      ),
    },
    {
      claim: 'It reads the whole set at once',
      source_id: sources.mrfix_docs,
      place: '/docs/checks',
      evidence: quote(
        'Index, tags, cross-references and revision dates are checked across all sheets.',
        'https://mrfix.codonic.dev/docs/checks',
        0,
      ),
    },
    {
      claim: 'Findings point at the place',
      source_id: sources.mrfix_docs,
      place: '/docs/findings',
      evidence: quote(
        'Open a finding to see the sheet and the region it is about.',
        'https://mrfix.codonic.dev/docs/findings',
        0,
      ),
    },
  ];
  const questions = [
    {
      id: 'price-public',
      question: 'Is the price per seat public?',
      claim: 'What a seat costs',
      place: 'Sales deck, autumn 2026.pdf, slide 14',
      choices: ['Yes, say it', 'No, offer a call'],
      asked_at: moment(1, '16:30').toISOString(),
      answer_by: moment(0, '08:30').toISOString(),
      default_action: 'write_without',
      defaulted_at: moment(0, '08:30').toISOString(),
    },
    {
      id: 'clash-beta',
      question: 'Are clash findings ready to be talked about, or still a beta?',
      claim: 'MrFix finds clashes between structural and MEP sheets',
      place: 'https://mrfix.codonic.dev/changelog',
      choices: ['Ready', 'Still a beta'],
      evidence: {
        quote: 'Beta, on for all studios.',
        from: 'site',
        source: 'https://mrfix.codonic.dev/changelog',
        read_at: moment(6, '03:12').toISOString(),
      },
      asked_at: moment(0, '06:12').toISOString(),
      answer_by: kit.ahead(1, '06:12').toISOString(),
      default_action: 'write_without',
    },
    {
      id: 'name-a-studio',
      question: 'May a studio that uses MrFix be named?',
      claim: null,
      place: null,
      choices: [],
      asked_at: moment(0, '06:12').toISOString(),
      answer_by: kit.ahead(1, '06:12').toISOString(),
      default_action: 'write_without',
    },
    {
      id: 'formats',
      question: 'Which file formats does MrFix read?',
      claim: 'It reads PDF',
      place: '/docs/formats',
      choices: [],
      asked_at: moment(90, '09:30').toISOString(),
      answer_by: moment(89, '09:30').toISOString(),
      default_action: 'write_without',
      answer: 'PDF only.',
      answered_at: moment(90, '10:15').toISOString(),
      answered_by: dana,
    },
  ];
  const mrfix = {
    org_id,
    product_id: products.mrfix,
    one_line: 'Plan reviews for architecture and engineering studios',
    one_line_from: from([sources.mrfix_site, '/']),
    description:
      'MrFix reviews a plan set before it is submitted. A studio uploads the sheets as PDF. MrFix returns findings, each linked to its sheet and region, and a reviewer accepts or returns every one.',
    description_from: from([sources.mrfix_site, '/how-it-works'], [sources.mrfix_docs, '/docs/findings']),
    proposed_type: 'business_platform',
    type_reasons: 'It is sold to studios by the seat, after a demo.',
    pricing: '',
    surfaces: ['web app'],
    traits: ['Sold by the seat', 'Reads PDF', 'Runs in the browser', 'English and Hebrew'],
    claims: list(claims),
    gaps: list(['No source says what a seat costs.', 'No customer is named with a permission.']),
    alternatives: list([
      { name: 'Sheetwise', how_it_differs: 'Compares two revisions of one sheet', named_in: 9 },
      { name: 'Draftline', how_it_differs: 'Checks drawing standards while a sheet is drawn', named_in: 4 },
      { name: 'Clashboard', how_it_differs: 'Works on models, not on sheets', named_in: 6 },
    ]),
    confidence: 0.86,
    saved_by: dana,
  };
  await buildProductProfile(kit, {
    ...mrfix,
    version: 1,
    state: 'confirmed',
    one_line: 'A second reader for plan sets',
    created_at: moment(90, '09:20'),
    confirmed_at: moment(90, '10:40'),
    confirmed_by: dana,
  });
  await buildProductProfile(kit, {
    ...mrfix,
    version: 7,
    state: 'confirmed',
    questions: list(questions),
    next_answer_by: kit.ahead(1, '06:12'),
    created_at: moment(4, '11:20'),
    confirmed_at: moment(4, '11:24'),
    confirmed_by: dana,
  });

  await buildProductProfile(kit, {
    org_id,
    product_id: products.pad,
    version: 3,
    state: 'confirmed',
    one_line: 'Turns an iPad or Android tablet into a pressure-sensitive pen tablet for a Mac or PC',
    one_line_from: from([sources.pad_site, '/'], [sources.pad_app_store, 'The listing']),
    description:
      'Pad runs on the tablet and on the computer. What the pen does on the tablet arrives in the drawing app on the computer, with its pressure and its tilt.',
    description_from: from([sources.pad_site, '/how']),
    proposed_type: 'store_app',
    type_reasons: 'It is found and installed in two app stores.',
    name_is_ambiguous: true,
    pricing: 'One purchase. The first 10 minutes of each session cost nothing.',
    surfaces: ['iPad', 'Android tablet', 'Mac', 'Windows'],
    traits: ['On two stores', 'One purchase', 'No account'],
    claims: list([
      { claim: 'Pressure and tilt', source_id: sources.pad_site, place: '/how' },
      { claim: 'Less than 20 milliseconds over a cable', source_id: sources.pad_site, place: '/latency' },
    ]),
    gaps: list(['No source says which Android tablets were tried.']),
    alternatives: list([
      { name: 'Inkbridge', how_it_differs: 'Mirrors the whole screen', named_in: 14 },
      { name: 'TabDraw', how_it_differs: 'Works over Wi-Fi alone', named_in: 7 },
    ]),
    confidence: 0.91,
    saved_by: dana,
    created_at: moment(30, '10:00'),
    confirmed_at: moment(30, '10:05'),
    confirmed_by: dana,
  });
  const hopsesh = {
    org_id,
    product_id: products.hopsesh,
    one_line: 'Continue a coding-agent session on another machine or in another agent',
    one_line_from: from([sources.hopsesh_repository, 'README.md:3']),
    description:
      'hopsesh packs a session of a coding agent and opens it again somewhere else. It is a command-line tool, and nothing leaves your own machines.',
    description_from: from([sources.hopsesh_repository, 'README.md:9']),
    proposed_type: 'open_source',
    type_reasons: 'It is a public repository under an open licence.',
    pricing: 'Costs nothing',
    surfaces: ['macOS', 'Linux'],
    traits: ['MIT licence', 'Command line', 'Installed with Homebrew'],
    claims: list([
      { claim: 'Nothing leaves your machines', source_id: sources.hopsesh_repository, place: 'README.md:41' },
    ]),
    alternatives: list([]),
    confidence: 0.94,
  };
  await buildProductProfile(kit, {
    ...hopsesh,
    version: 1,
    state: 'confirmed',
    saved_by: lin,
    created_at: moment(29, '09:00'),
    confirmed_at: moment(28, '11:40'),
    confirmed_by: lin,
  });
  // A newer version waits. The confirmed one holds until a person says yes.
  await buildProductProfile(kit, {
    ...hopsesh,
    version: 2,
    surfaces: ['macOS', 'Linux', 'Windows'],
    created_at: moment(2, '07:00'),
  });
  await buildProductProfile(kit, {
    org_id,
    product_id: products.tabkeeper,
    version: 1,
    state: 'confirmed',
    one_line: 'Puts the tabs of a project away until you come back to it',
    proposed_type: 'browser_extension',
    confidence: 0.8,
    saved_by: omar,
    created_at: moment(84, '12:20'),
    confirmed_at: moment(83, '09:00'),
    confirmed_by: omar,
  });
}
