/**
 * What the answer engines said: the prompts, their sets, a round each week, the answers with who they named and
 * what they cited. Chapter 10, chapter 27 section 8, the screens ProductAIAnswers, AnswerPrompt and AnswerSources.
 */
import { buildSample } from '../../builders/measurement.ts';
import {
  buildAnswerCitation,
  buildAnswerMention,
  buildCitedSource,
  buildNamedProduct,
  buildPrompt,
  buildPromptSet,
  buildSampleRound,
} from '../../builders/search_answers.ts';
import { fixedId } from '../../ids.ts';
import { codonic, people, tidewater } from '../index.ts';
import { products, promptSets, prompts } from './ids.ts';
import type { Kit } from './kit.ts';

const engines = ['chatgpt', 'perplexity', 'gemini', 'claude'] as const;
/** How much more or less often than the others an engine names a product. */
const leaning = { chatgpt: 1.2, perplexity: 1.5, gemini: 0.7, claude: 0.8 } as const;
const searches = { chatgpt: 0.62, perplexity: 1, gemini: 0.75, claude: 0.4 } as const;

interface Asked {
  readonly key: string;
  readonly text: string;
  readonly kind: string;
  /** The share of the answers that name the product, in the last window. */
  readonly share: number;
  readonly need?: string;
  readonly state?: 'pilot' | 'retired';
}
interface Rival {
  readonly name: string;
  readonly share: number;
  readonly aliases?: readonly string[];
}
interface Cited {
  readonly url: string;
  readonly kind: string;
  readonly share: number;
  readonly names_us: 'yes' | 'no' | 'unknown';
  readonly way_in: string;
  readonly title: string;
}
interface Sampled {
  readonly org_id: string;
  readonly product_id: string;
  readonly name: string;
  readonly set: string;
  readonly country: string;
  readonly rounds: number;
  readonly runs: number;
  readonly asked: readonly Asked[];
  readonly rivals: readonly Rival[];
  readonly cited: readonly Cited[];
  readonly by: string;
}

/** A share between 0 and 1 that is the same in every database. */
function chance(...words: readonly (string | number)[]): number {
  return Number.parseInt(fixedId('chance', words.join(' ')).slice(0, 8), 16) / 0x1_0000_0000;
}

export async function seedAnswersOf(kit: Kit, given: Sampled): Promise<void> {
  const { moment, later } = kit;
  const { org_id, product_id } = given;
  const own = { org_id, product_id } as const;
  const promptId = (key: string) =>
    (prompts as Readonly<Record<string, string>>)[key] ?? fixedId('prompt', key);
  for (const { key, text, kind, need = '', state = 'active' } of given.asked) {
    await buildPrompt(kit, {
      ...own,
      id: promptId(key),
      text,
      kind,
      need,
      origin: state === 'pilot' ? 'person' : 'search_console',
      origin_ref: state === 'pilot' ? null : text,
      state,
      added_by: given.by,
      ...(state === 'retired' ? { retired_at: moment(9, '10:00') } : {}),
      created_at: moment(state === 'pilot' ? 2 : 80, '10:00'),
    });
  }
  const live = given.asked.filter(({ state }) => state === undefined);
  await buildPromptSet(kit, {
    ...own,
    id: given.set,
    version: 3,
    state: 'released',
    setting: { country: given.country, language: 'en' },
    engines: [...engines],
    runs_per_round: given.runs,
    prompt_ids: live.map(({ key }) => promptId(key)),
    released_at: moment(80, '11:00'),
    created_by: given.by,
    created_at: moment(80, '10:30'),
  });
  const named = async (name: string, values: object) =>
    (
      await buildNamedProduct(kit, {
        ...own,
        id: fixedId('named_product', `${product_id} ${name}`),
        name,
        confirmed_at: moment(70, '10:00'),
        confirmed_by: given.by,
        created_at: moment(78, '10:00'),
        ...values,
      })
    ).id as unknown as string;
  const ours = await named(given.name, { is_ours: true });
  const rivals = await Promise.all(
    given.rivals.map(async ({ name, aliases = [], share }) => ({
      share,
      name,
      id: await named(name, { is_competitor: true, aliases: [...aliases] }),
    })),
  );
  await named('A tool that nobody looked at yet', { confirmed_at: null, confirmed_by: null });
  const sources = [];
  for (const { url, kind, names_us, way_in, share, title } of given.cited) {
    const id = fixedId('cited_source', `${product_id} ${url}`);
    const { host } = new URL(url);
    await buildCitedSource(kit, {
      ...own,
      id,
      url,
      host,
      kind,
      names_us,
      way_in,
      checked_at: moment(1, '04:00'),
      created_at: moment(70, '15:00'),
    });
    sources.push({ id, url, host, share, title });
  }

  for (let n = 0; n < given.rounds; n += 1) {
    const days = 1 + n * 7;
    const opens = moment(days, '13:00');
    if (opens < kit.oldest) break;
    const round_id = fixedId('sample_round', `${product_id} ${n}`);
    const planned = live.length * given.runs * engines.length;
    // The engine that changed its page in one round: those answers are missing, and the round says so.
    const isLost = (engine: string, prompt: number) => n === 2 && engine === 'gemini' && prompt < 2;
    const lost = n === 2 ? Math.min(2, live.length) * given.runs : 0;
    await buildSampleRound(kit, {
      ...own,
      id: round_id,
      prompt_set_id: given.set,
      set_version: 3,
      opens_at: opens,
      state: 'closed',
      opened_at: opens,
      closed_at: new Date(opens.getTime() + 5 * 3_600_000),
      planned,
      read: planned - lost,
      failed: lost,
      estimated_cost_micros: planned * 6_800,
      cost_micros: planned * 6_400,
      created_at: moment(days + 1, '13:00'),
    });
    // The product is named more often than three months ago.
    const growth = 1 - n * 0.062;
    for (const [p, prompt] of live.entries()) {
      for (const engine of engines) {
        for (let run = 1; run <= given.runs; run += 1) {
          const about = [product_id, n, prompt.key, engine, run] as const;
          const sampled_at = new Date(opens.getTime() + ((p * 7 + run * 23) % 280) * 60_000);
          const sample_id = fixedId('sample', about.join(' '));
          const base = {
            ...own,
            id: sample_id,
            prompt_id: promptId(prompt.key),
            round_id,
            engine,
            run_no: run,
            in_headline: prompt.kind !== 'brand',
            setting: { country: given.country, language: 'en', signed_in: engine !== 'perplexity' },
            sampled_at,
            created_at: sampled_at,
          } as const;
          if (isLost(engine, p)) {
            await buildSample(later, { ...base, state: 'failed', failed_reason: 'interface_changed' });
            continue;
          }
          const isSearched = chance(...about, 'searched') < searches[engine];
          const isNamed = chance(...about, 'ours') < prompt.share * growth * leaning[engine];
          const others = rivals.filter(({ share, name }) => chance(...about, name) < share);
          const isFirst = isNamed && (others.length === 0 || chance(...about, 'first') < 0.3);
          const order = [
            ...(isFirst ? [{ id: ours, name: given.name }] : []),
            ...others,
            ...(isNamed && !isFirst ? [{ id: ours, name: given.name }] : []),
          ];
          const names = order.map(({ name }) => name);
          const raw =
            names.length === 0
              ? 'Most people start with a checklist: the index against the sheets, then the schedules against the plans. Do it with a second pair of eyes.'
              : `Most people reach for ${names.join(', then ')}. Smaller teams sometimes use a shared checklist instead.`;
          await buildSample(later, {
            ...base,
            state: 'ok',
            asked_at: sampled_at,
            searched: isSearched ? 'yes' : 'no',
            fanout_queries: isSearched ? ([prompt.text, `${prompt.text} review`] as never) : ([] as never),
            named: isNamed,
            named_first: isFirst,
            named_by: isNamed ? 'match' : null,
            raw,
            reader_version: '4',
            adapter_version: '2',
            duration_ms: 14_000 + Math.round(chance(...about, 'ms') * 22_000),
            cost_micros: 6_400,
          });
          for (const [place, { id, name }] of order.entries()) {
            await buildAnswerMention(later, {
              ...own,
              sample_id,
              sampled_at,
              named_product_id: id,
              order: place + 1,
              stance: place === 0 ? 'recommended' : 'listed',
              described: id === ours ? (chance(...about, 'said') < 0.8 ? 'accurate' : 'outdated') : null,
              quote: name,
              created_at: sampled_at,
            });
          }
          if (!isSearched) continue;
          const cites = sources.filter(({ share, url }) => chance(...about, url) < share);
          for (const [place, { id, url, host, title }] of cites.entries()) {
            await buildAnswerCitation(later, {
              ...own,
              sample_id,
              sampled_at,
              url,
              host,
              title,
              position: place + 1,
              cited_source_id: id,
              created_at: sampled_at,
            });
          }
        }
      }
    }
  }
  await buildSampleRound(kit, {
    ...own,
    id: fixedId('sample_round', `${product_id} next`),
    prompt_set_id: given.set,
    set_version: 3,
    opens_at: kit.ahead(6, '13:00'),
    planned: live.length * given.runs * engines.length,
    estimated_cost_micros: live.length * given.runs * engines.length * 6_800,
    created_at: moment(1, '18:00'),
  });
}

export async function seedAnswers(kit: Kit): Promise<void> {
  const { moment } = kit;
  const org_id = codonic.id;
  const dana = people.dana.membershipId;
  await seedAnswersOf(kit, {
    org_id,
    product_id: products.mrfix,
    name: 'MrFix',
    set: promptSets.mrfix,
    country: 'NO',
    rounds: 13,
    runs: 2,
    by: dana,
    asked: [
      {
        key: 'shortlist',
        text: 'best software to check architectural drawings before submission',
        kind: 'best_of',
        share: 0.03,
        need: 'A studio is ready to choose',
      },
      { key: 'small_studio', text: 'how do small studios do QA on a plan set', kind: 'how_to', share: 0.41 },
      {
        key: 'alternatives',
        text: 'Sheetwise alternatives for a five person office',
        kind: 'alternative',
        share: 0.09,
      },
      {
        key: 'clashes',
        text: 'AI tool that finds clashes between structural and MEP sheets',
        kind: 'feature',
        share: 0.28,
      },
      { key: 'what_is', text: 'what is MrFix', kind: 'brand', share: 0.72 },
      { key: 'hebrew', text: 'is there a plan review tool that works in Hebrew', kind: 'fit', share: 0.55 },
      {
        key: 'returned',
        text: 'my building application was returned for drawing errors, what now',
        kind: 'problem',
        share: 0.18,
      },
      {
        key: 'checklist',
        text: 'how to check a plan set the evening before it goes out',
        kind: 'how_to',
        share: 0.34,
      },
      {
        key: 'draftline',
        text: 'Draftline or Sheetwise for a small architecture firm',
        kind: 'comparison',
        share: 0.06,
      },
      {
        key: 'consultants',
        text: 'best way to check drawings from outside engineers',
        kind: 'best_of',
        share: 0.05,
      },
      { key: 'sheet_index', text: 'free sheet index checker', kind: 'feature', share: 0.12, state: 'pilot' },
      {
        key: 'old_prompt',
        text: 'drawing review software 2025',
        kind: 'best_of',
        share: 0.02,
        state: 'retired',
      },
    ],
    rivals: [
      { name: 'Sheetwise', share: 0.43, aliases: ['Sheetwise Review'] },
      { name: 'Draftline', share: 0.29 },
      { name: 'Clashboard', share: 0.17 },
    ],
    cited: [
      {
        url: 'https://reviews.example/plan-review-software',
        kind: 'review_directory',
        share: 0.38,
        names_us: 'no',
        way_in: 'form',
        title: 'Plan review software, compared',
      },
      {
        url: 'https://docs.sheetwise.example/help',
        kind: 'other_product',
        share: 0.26,
        names_us: 'no',
        way_in: 'none',
        title: 'Help pages of Sheetwise',
      },
      {
        url: 'https://bestof.example/plan-tools-2026',
        kind: 'list_article',
        share: 0.24,
        names_us: 'no',
        way_in: 'author',
        title: 'The best plan tools of 2026',
      },
      {
        url: 'https://community.example/t/plan-qa',
        kind: 'community_thread',
        share: 0.21,
        names_us: 'no',
        way_in: 'thread',
        title: 'How do you check a set?',
      },
      {
        url: 'https://blog.example/three-tools',
        kind: 'comparison_article',
        share: 0.17,
        names_us: 'no',
        way_in: 'author',
        title: 'Three tools for the last evening',
      },
      {
        url: 'https://mrfix.codonic.dev/guides/plan-set-qa',
        kind: 'own_page',
        share: 0.14,
        names_us: 'yes',
        way_in: 'ours',
        title: 'Plan set QA for small studios',
      },
      {
        url: 'https://videos.example/watch/drawing-check',
        kind: 'video',
        share: 0.11,
        names_us: 'unknown',
        way_in: 'none',
        title: 'A drawing check, start to end',
      },
      {
        url: 'https://mrfix.codonic.dev/compare/draftline',
        kind: 'own_page',
        share: 0.09,
        names_us: 'yes',
        way_in: 'ours',
        title: 'MrFix and Draftline, compared',
      },
    ],
  });
  await buildPromptSet(kit, {
    id: promptSets.mrfix_next,
    org_id,
    product_id: products.mrfix,
    version: 4,
    setting: { country: 'NO', language: 'en' },
    engines: [...engines],
    runs_per_round: 2,
    prompt_ids: [
      prompts.shortlist,
      prompts.small_studio,
      prompts.alternatives,
      prompts.clashes,
      prompts.what_is,
      fixedId('prompt', 'sheet_index'),
    ],
    answer_by: kit.ahead(1, '10:00'),
    default_action: 'release',
    created_by: dana,
    created_at: moment(1, '10:00'),
  });
  await seedAnswersOf(kit, {
    org_id,
    product_id: products.pad,
    name: 'Pad',
    set: promptSets.pad,
    country: 'US',
    rounds: 9,
    runs: 2,
    by: people.lin.membershipId,
    asked: [
      {
        key: 'pad_cheap',
        text: 'cheapest way to get a pen tablet with pressure',
        kind: 'best_of',
        share: 0.22,
      },
      {
        key: 'pad_what_is',
        text: 'can I use my iPad as a pen tablet for a Windows PC',
        kind: 'how_to',
        share: 0.52,
      },
      {
        key: 'pad_android',
        text: 'use an Android tablet as a drawing tablet for a Mac',
        kind: 'how_to',
        share: 0.46,
      },
      {
        key: 'pad_lag',
        text: 'which tablet app has the least delay when drawing',
        kind: 'feature',
        share: 0.3,
      },
      { key: 'pad_other', text: 'Inkbridge alternatives', kind: 'alternative', share: 0.31 },
    ],
    rivals: [
      { name: 'Inkbridge', share: 0.48 },
      { name: 'TabDraw', share: 0.3 },
    ],
    cited: [
      {
        url: 'https://drawing.example/tablets-compared',
        kind: 'comparison_article',
        share: 0.4,
        names_us: 'yes',
        way_in: 'author',
        title: 'Tablets, compared by a painter',
      },
      {
        url: 'https://pad.codonic.dev/guides/ipad-windows',
        kind: 'own_page',
        share: 0.22,
        names_us: 'yes',
        way_in: 'ours',
        title: 'iPad as a pen tablet on Windows',
      },
      {
        url: 'https://apps.apple.com/us/app/pad/id6480012345',
        kind: 'store_page',
        share: 0.16,
        names_us: 'yes',
        way_in: 'ours',
        title: 'Pad in the App Store',
      },
    ],
  });
  await seedAnswersOf(kit, {
    org_id,
    product_id: products.hopsesh,
    name: 'hopsesh',
    set: promptSets.hopsesh,
    country: 'US',
    rounds: 4,
    runs: 2,
    by: people.lin.membershipId,
    asked: [
      {
        key: 'hop_move',
        text: 'how do I continue a coding agent session on another machine',
        kind: 'how_to',
        share: 0.22,
      },
      {
        key: 'hop_switch',
        text: 'resume a coding session in a different agent',
        kind: 'feature',
        share: 0.14,
      },
      {
        key: 'hop_open',
        text: 'open source tool to keep an agent session when I switch computers',
        kind: 'best_of',
        share: 0.08,
      },
    ],
    rivals: [{ name: 'A synced folder', share: 0.35 }],
    cited: [
      {
        url: 'https://dev.to/codonic/one-session-two-agents',
        kind: 'own_page',
        share: 0.2,
        names_us: 'yes',
        way_in: 'ours',
        title: 'One session, two agents',
      },
      {
        url: 'https://github.com/codonic/hopsesh',
        kind: 'documentation',
        share: 0.24,
        names_us: 'yes',
        way_in: 'pull_request',
        title: 'codonic/hopsesh',
      },
    ],
  });
}

export const seedDriftAnswers = (kit: Kit): Promise<void> =>
  seedAnswersOf(kit, {
    org_id: tidewater.id,
    product_id: products.driftlog,
    name: 'Driftlog',
    set: promptSets.driftlog,
    country: 'GB',
    rounds: 5,
    runs: 1,
    by: people.ravi.membershipId,
    asked: [
      { key: 'drift_log', text: 'app to log harbour buoys without a signal', kind: 'fit', share: 0.3 },
      { key: 'drift_paper', text: 'replace the paper log of a harbour', kind: 'problem', share: 0.15 },
    ],
    rivals: [{ name: 'Harbourbook', share: 0.4 }],
    cited: [
      {
        url: 'https://driftlog.tidewater.example/',
        kind: 'own_page',
        share: 0.2,
        names_us: 'yes',
        way_in: 'ours',
        title: 'Driftlog',
      },
    ],
  });
