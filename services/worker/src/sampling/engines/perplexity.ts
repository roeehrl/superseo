/** Perplexity, the web app with no sign-in. Chapter 10 section 4.1. */
import { assistant } from '../../sampling_round_jobs/assistant.ts';
import { browserEngine } from '../engine.ts';

export default browserEngine(
  assistant({
    key: 'perplexity',
    version: 'perplexity-web-1',
    start: 'https://www.perplexity.ai/',
    field: 'Ask anything…',
    control: 'Submit',
    // Without a sign-in it says no more than that it chose the best one.
    model: null,
    // The question itself stands over its answer, as the only heading of the first rank.
    answer: /\S/,
    rank: 1,
    end: /^(?:Share|Export|Rewrite|Copy|Helpful|Not helpful)$/i,
    busy: /^(?:Stop(?: generating)?(?: response)?|Pause)$/i,
    limited:
      /^(?:You['’]ve (?:reached|hit|used) .{0,60}\b(?:limit|searches)\b|Too many requests|Sign in to (?:continue|keep asking))/i,
    aside: /^(?:Searching|Reading sources|Reviewed \d+ sources|Completed \d+ steps?|Working|Thinking)[.…]*$/i,
    searched: /^(?:Searching|Reviewed \d+ sources|\d+ sources)/i,
    silent: 'no',
    query: /^Search(?:ing|ed)(?: for)? ["“](.+?)["”]/i,
    sources: /^\d+ sources$/i,
    list: /^(?:Sources|\d+ sources|Links)$/i,
    beside: /^(?:Reviewed|More|Not cited)$/i,
    own: /(?:^|\.)perplexity\.ai$/,
  }),
);
