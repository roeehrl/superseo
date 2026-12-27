/** ChatGPT, the web app in a temporary chat. Chapter 10 section 4.1. */
import { assistant } from '../../sampling_round_jobs/assistant.ts';
import { browserEngine } from '../engine.ts';

export default browserEngine(
  assistant({
    key: 'chatgpt',
    version: 'chatgpt-web-1',
    start: 'https://chatgpt.com/?temporary-chat=true',
    field: 'Chat with ChatGPT',
    control: 'Send prompt',
    model: /^Model selector, current model is (.+)$/,
    answer: /^ChatGPT said:?$/i,
    end: /^(?:Copy(?: response)?|Good response|Bad response)$/i,
    busy: /^Stop (?:streaming|generating|answering)$/i,
    limited:
      /^(?:You['’]ve (?:reached|hit) (?:your|our|the) .{0,60}\blimit\b|Too many requests|You['’]re sending messages too quickly)/i,
    aside: /^(?:Searching(?: the web)?|Searched(?: \d+ (?:sites|websites))?|Thought for .{1,30}|Thinking)[.…]*$/i,
    searched: /^Search(?:ing|ed)\b/i,
    silent: 'no',
    query: /^Search(?:ing|ed) (?:the web )?for ["“](.+?)["”]/i,
    sources: /^(?:\d+ )?Sources$/i,
    list: /^(?:Citations|Sources)$/i,
    beside: /^More$/i,
    own: /(?:^|\.)(?:chatgpt\.com|openai\.com|oaiusercontent\.com)$/,
  }),
);
