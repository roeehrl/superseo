/** Gemini, the web app. No address opens a temporary chat there, so it is a new chat. Chapter 10 section 4.1. */
import { assistant } from '../../sampling_round_jobs/assistant.ts';
import { browserEngine } from '../engine.ts';

export default browserEngine(
  assistant({
    key: 'gemini',
    version: 'gemini-web-1',
    start: 'https://gemini.google.com/app',
    field: 'Enter a prompt for Gemini',
    control: 'Send message',
    model: /^Open mode picker, currently (.+)$/,
    answer: /^Gemini said\b/i,
    end: /^(?:Good response|Bad response|Copy|Redo|Share & export)$/i,
    busy: /^Stop (?:response|generating)$/i,
    limited:
      /^(?:You['’]ve reached your .{0,60}\blimit\b|Too many requests|I['’]m getting a lot of requests right now)/i,
    aside: /^(?:Show thinking|Just a (?:sec|second)|Search(?:ing|ed)(?: Google| the web)?|Thinking)[.…]*$/i,
    searched: /^(?:Searching|Searched)\b/i,
    // Its page does not say whether it searched when it names no source.
    silent: 'unknown',
    query: /^Search(?:ing|ed)(?: Google| the web)? for ["“](.+?)["”]/i,
    sources: /^(?:\d+ )?Sources$/i,
    list: /^Sources$/i,
    beside: /^(?:Related|More)$/i,
    own: /(?:^|\.)(?:gemini|accounts|support|policies|myactivity|www)\.google\.com$/,
  }),
);
