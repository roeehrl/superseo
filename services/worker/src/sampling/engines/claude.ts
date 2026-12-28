/** Claude, the web app in an incognito chat. Chapter 10 section 4.1. */
import { assistant } from '../../sampling_round_jobs/assistant.ts';
import { browserEngine } from '../engine.ts';

export default browserEngine(
  assistant({
    key: 'claude',
    version: 'claude-web-1',
    start: 'https://claude.ai/new?incognito=true',
    field: 'Write your prompt to Claude',
    control: 'Send message',
    model: /^Model: (.+)$/,
    answer: /^Claude responded\b/i,
    end: /^(?:Copy|Give positive feedback|Give negative feedback|Retry)$/i,
    busy: /^Stop response$/i,
    limited:
      /^(?:You['’]ve (?:reached|hit) your .{0,60}\blimit\b|You are out of (?:free )?messages|Too many requests)/i,
    aside: /^(?:Searching the web|Searched the web|Thinking|Thought for .{1,30})[.…]*$/i,
    searched: /^Search(?:ing|ed) the web/i,
    silent: 'no',
    query: /^(?:Search(?:ing|ed) the web for )?["“](.+?)["”](?: \d+ results)?$/i,
    sources: /^(?:\d+ )?Sources$/i,
    list: /^Sources$/i,
    beside: /^(?:More|Not cited)$/i,
    own: /(?:^|\.)(?:claude\.ai|claude\.com|anthropic\.com)$/,
  }),
);
