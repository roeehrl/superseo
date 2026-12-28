/**
 * What the four assistants have in common on their pages: a field, a control, an answer under a heading of its own
 * with its buttons below it, and a list of sources that opens. An engine's file says in which words. Chapter 10
 * sections 4.1 and 4.2.
 *
 * The words are those of the English interface. A sampling account is kept in it, whatever language its prompts have:
 * a page in another one is `interface_changed`, and never a reading that is half right.
 */
import type { AnswerEngine } from '@superseo/api-contract/manifest/metrics';
import type { BrowserEngine } from '../sampling/engine.ts';
import { linesOf, linksIn, type PageLine, sourcesOf, textOfAnswer } from './page-lines.ts';

export interface AssistantWords {
  readonly key: AnswerEngine;
  readonly version: string;
  /** A new conversation, in the temporary mode where an address opens one. */
  readonly start: string;
  /** The name of the field and of the control, whole. */
  readonly field: string;
  readonly control: string;
  /** The button that shows the model, with the model's name as its first group. Null: it does not say. */
  readonly model: RegExp | null;
  /** The heading over an answer. */
  readonly answer: RegExp;
  /** The rank of that heading, where its words alone do not tell it from one inside the answer. */
  readonly rank?: number;
  /** The buttons under an answer that has ended. */
  readonly end: RegExp;
  /** The button that stops an answer that has not. */
  readonly busy: RegExp;
  /** The engine's own words for "too many". */
  readonly limited: RegExp;
  /** The words of its work beside the answer, which are none of the answer. */
  readonly aside: RegExp;
  /** The words that say it searched. */
  readonly searched: RegExp;
  /** What it means when there are neither such words nor sources. */
  readonly silent: 'no' | 'unknown';
  /** One search that it shows, as the first group. */
  readonly query: RegExp;
  /** The button that opens the sources, and the heading over their list. */
  readonly sources: RegExp;
  readonly list: RegExp;
  /** The heading inside the list over those that the answer does not point to. */
  readonly beside: RegExp;
  /** The hosts of the engine itself. */
  readonly own: RegExp;
}

export function assistant(words: AssistantWords): BrowserEngine {
  /** The one answer of a new conversation: from its heading to its buttons. `to` is null while it is being written. */
  const find = (lines: readonly PageLine[]) => {
    const from = lines.findIndex(
      ({ role, name, level }) =>
        role === 'heading' && words.answer.test(name) && (words.rank === undefined || level === words.rank),
    );
    if (from === -1) return null;
    const to = lines.findIndex(
      ({ role, name }, at) => at > from && role === 'button' && words.end.test(name),
    );
    return { from, to: to === -1 ? null : to };
  };
  return {
    key: words.key,
    version: words.version,
    start: () => words.start,
    types: { field: words.field, control: words.control },
    setting(page) {
      const lines = linesOf(page);
      const isKnown = lines.some(
        ({ role, name }) => /^(?:textbox|searchbox|combobox)$/.test(role) && name === words.field,
      );
      // Under an answer the field may have another name, and the answer is known by its own heading.
      if (!isKnown && find(lines) === null) return null;
      const { model } = words;
      const shown = lines.flatMap(({ role, name }) =>
        model !== null && role === 'button' ? (model.exec(name)?.[1]?.trim() ?? []) : [],
      );
      return { model_name: shown[0] ?? null };
    },
    isLimited(page) {
      const lines = linesOf(page);
      const answer = find(lines);
      // An answer may speak of limits itself. Only what stands outside of a finished one is the engine's.
      return lines.some(
        ({ role, name }, at) =>
          !/^(?:link|textbox)$/.test(role) &&
          words.limited.test(name) &&
          (answer === null || answer.to === null || at < answer.from || at > answer.to),
      );
    },
    isDone(page) {
      const lines = linesOf(page);
      const answer = find(lines);
      return (
        answer !== null &&
        answer.to !== null &&
        !lines.some(({ role, name }) => role === 'button' && words.busy.test(name))
      );
    },
    openSources(page) {
      const lines = linesOf(page);
      const from = find(lines)?.from ?? 0;
      const button = lines.find(
        ({ role, name, ref, states }, at) =>
          at > from &&
          role === 'button' &&
          ref !== null &&
          words.sources.test(name) &&
          // A read may only press what says that it opens something.
          /\bcollapsed\b/.test(states),
      );
      return button?.ref == null ? null : { kind: 'expand', element: button.ref };
    },
    read(page) {
      const lines = linesOf(page);
      const answer = find(lines);
      if (answer === null || answer.to === null) return null;
      const own = lines.slice(answer.from + 1, answer.to);
      const text = textOfAnswer(own, words.aside);
      if (text === '') return null;
      const list = lines.findIndex(
        ({ role, name }, at) => at > (answer.to ?? 0) && role === 'heading' && words.list.test(name),
      );
      const listed = list === -1 ? [] : lines.slice(list);
      const beside = listed.findIndex(({ role, name }) => role === 'heading' && words.beside.test(name));
      const pointed = beside === -1 ? listed : listed.slice(0, beside);
      const sources = sourcesOf([
        ...linksIn(own, words.own, true),
        ...linksIn(pointed, words.own, true),
        ...linksIn(beside === -1 ? [] : listed.slice(beside), words.own, false),
      ]);
      const said = own.filter(({ role }) => role === 'button' || role === 'text' || role === 'status');
      const fanout_queries = [
        ...new Set(said.flatMap(({ name }) => words.query.exec(name)?.[1]?.trim() ?? [])),
      ];
      const hasSearched =
        sources.length > 0 || fanout_queries.length > 0 || said.some(({ name }) => words.searched.test(name));
      return { text, searched: hasSearched ? 'yes' : words.silent, fanout_queries, sources };
    },
  };
}
