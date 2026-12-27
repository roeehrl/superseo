/**
 * Google AI Overviews: the part of the results page over the results, when there is one. Chapter 10 section 4.1. The
 * prompt is typed as a search, so nothing is typed on the page. A page without an overview is an answer with no words:
 * it names nobody.
 */
import type { PageLine } from '../../sampling_round_jobs/page-lines.ts';
import { linesOf, linksIn, sourcesOf, textOfAnswer } from '../../sampling_round_jobs/page-lines.ts';
import { browserEngine } from '../engine.ts';
import { readResults, resultsAddress } from '../results-page.ts';

/** The heading of an overview, and the words of one that is still being written, by the language of the page. */
const words = {
  en: { heading: /^AI overview/i, busy: /^(?:Generating|Searching|Thinking)[.…]*$/i },
  de: { heading: /^übersicht mit KI/i, busy: /^(?:Wird generiert|Suche läuft)[.…]*$/i },
  fr: { heading: /^aperçu (?:IA|généré par IA)/i, busy: /^(?:Génération|Recherche)[^.…]{0,20}[.…]*$/i },
  es: { heading: /^(?:visión general creada por IA|resumen de IA)/i, busy: /^(?:Generando|Buscando)[.…]*$/i },
  it: { heading: /^panoramica AI/i, busy: /^(?:Generazione|Ricerca)(?: in corso)?[.…]*$/i },
  pt: { heading: /^visão geral (?:criada por|de) IA/i, busy: /^(?:Gerando|A gerar|Pesquisando)[.…]*$/i },
  nl: { heading: /^AI-overzicht/i, busy: /^(?:Genereren|Zoeken)[.…]*$/i },
} as const;
/** The languages in which an overview is told from a page that has none. */
export const overviewLanguages: readonly string[] = Object.keys(words);
const all = Object.values(words);

function overviewOf(page: string): readonly PageLine[] | null {
  const lines = linesOf(page);
  const from = lines.findIndex(
    ({ role, name }) => role === 'heading' && all.some(({ heading }) => heading.test(name.trim())),
  );
  if (from === -1) return null;
  const rank = lines[from]?.level ?? 1;
  const to = lines.findIndex(
    ({ role, level }, at) => at > from && role === 'heading' && (level ?? 6) <= rank,
  );
  return lines.slice(from + 1, to === -1 ? lines.length : to);
}
const isKnown = (page: string): boolean =>
  overviewOf(page) !== null || overviewLanguages.some((language) => readResults(page, language) !== null);

export default browserEngine({
  key: 'ai_overviews',
  version: 'google-overview-1',
  start: ({ prompt, language, country }) => resultsAddress({ text: prompt, language, country }),
  types: null,
  setting: (page) => (isKnown(page) ? { model_name: null } : null),
  isLimited: (page) => overviewOf(page) === null && /unusual traffic|too many requests/i.test(page),
  isDone: (page) =>
    !(overviewOf(page) ?? []).some(({ name }) => all.some(({ busy }) => busy.test(name.trim()))),
  openSources(page) {
    const more = (overviewOf(page) ?? []).find(
      ({ role, ref, states }) => role === 'button' && ref !== null && /\bcollapsed\b/.test(states),
    );
    return more?.ref == null ? null : { kind: 'expand', element: more.ref };
  },
  read(page) {
    if (!isKnown(page)) return null;
    const own = overviewOf(page);
    if (own === null) return { text: '', searched: 'unknown', fanout_queries: [], sources: [] };
    const text = textOfAnswer(own);
    if (text === '') return null;
    const google = /(?:^|\.)google\.[a-z.]+$/;
    return { text, searched: 'yes', fanout_queries: [], sources: sourcesOf(linksIn(own, google, true)) };
  },
});
