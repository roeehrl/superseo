/** The pages of the engines as `browser.read` gives them, with the words of an answer put in. */

export interface Shown {
  readonly text: readonly string[];
  readonly model?: string;
  readonly cited?: readonly { readonly url: string; readonly title: string }[];
}
const at = (n: number) => `e${n}`;
const button = (n: number, name: string, states = '') =>
  `  button ${at(n)} ${JSON.stringify(name)}${states === '' ? '' : ` ${states}`}`;
const links = (from: number, cited: Shown['cited'] = []) =>
  cited.map(({ url, title }, n) => `    link ${at(from + n)} ${JSON.stringify(title)} -> ${url}`);
const words = (text: readonly string[]) => text.map((line) => `  ${line}`);

export const chatgpt = {
  fresh: (model = 'Model A') =>
    [
      'document "ChatGPT"',
      button(1, `Model selector, current model is ${model}`),
      '  heading 1 "Temporary Chat"',
      '  textbox e2 "Chat with ChatGPT"',
      button(3, 'Send prompt', 'disabled'),
    ].join('\n'),
  answering: (model = 'Model A') =>
    [
      'document "ChatGPT"',
      button(1, `Model selector, current model is ${model}`),
      '  heading 5 "You said:"',
      '  a question',
      '  heading 6 "ChatGPT said:"',
      '  Searching the web',
      '  textbox e2 "Chat with ChatGPT"',
      button(3, 'Stop streaming'),
    ].join('\n'),
  finished: ({ text, model = 'Model A', cited }: Shown) =>
    [
      'document "ChatGPT"',
      button(1, `Model selector, current model is ${model}`),
      '  heading 5 "You said:"',
      '  a question',
      '  heading 6 "ChatGPT said:"',
      ...(cited === undefined ? [] : ['  Searched the web']),
      ...words(text),
      button(10, 'Copy response'),
      button(11, 'Good response'),
      ...(cited === undefined ? [] : [button(12, 'Sources', 'collapsed')]),
      '  textbox e2 "Chat with ChatGPT"',
    ].join('\n'),
  open: (shown: Shown) =>
    [
      chatgpt.finished(shown).replace(' collapsed', ' expanded'),
      '  heading 2 "Citations"',
      ...links(20, shown.cited),
      '  heading 3 "More"',
      '    link e90 "Read beside it" -> https://beside.example/page',
    ].join('\n'),
  limited: () =>
    [
      'document "ChatGPT"',
      "  You've reached our limit of messages per hour. Try again later.",
      '  textbox e2 "Chat with ChatGPT"',
    ].join('\n'),
};

export const perplexity = {
  fresh: () =>
    ['document "Perplexity"', '  textbox e2 "Ask anything…"', button(3, 'Submit', 'disabled')].join('\n'),
  answering: () =>
    [
      'document "Perplexity"',
      '  heading 1 "a question"',
      '  Searching',
      button(4, 'Stop generating response'),
    ].join('\n'),
  finished: ({ text, cited = [] }: Shown) =>
    [
      'document "Perplexity"',
      '  heading 1 "a question"',
      ...words(text),
      ...links(20, cited),
      button(10, 'Share'),
      button(11, 'Copy'),
      '  textbox e2 "Ask a follow-up"',
    ].join('\n'),
  limited: () => ['document "Perplexity"', '  Too many requests', '  textbox e2 "Ask anything…"'].join('\n'),
};

export const gemini = {
  fresh: (model = 'Fast') =>
    [
      'document "Google Gemini"',
      button(1, `Open mode picker, currently ${model}`),
      '  textbox e2 "Enter a prompt for Gemini"',
      button(3, 'Send message', 'disabled'),
    ].join('\n'),
  answering: (model = 'Fast') =>
    [
      'document "Google Gemini"',
      button(1, `Open mode picker, currently ${model}`),
      '  heading 2 "Gemini said"',
      '  Just a sec...',
      button(3, 'Stop response'),
      '  textbox e2 "Enter a prompt for Gemini"',
    ].join('\n'),
  finished: ({ text, model = 'Fast', cited = [] }: Shown) =>
    [
      'document "Google Gemini"',
      button(1, `Open mode picker, currently ${model}`),
      '  heading 2 "Gemini said"',
      ...words(text),
      button(10, 'Good response'),
      ...(cited.length === 0 ? [] : ['  heading 2 "Sources"', ...links(20, cited)]),
      '  textbox e2 "Enter a prompt for Gemini"',
    ].join('\n'),
  limited: () =>
    [
      'document "Google Gemini"',
      "  You've reached your limit for today",
      '  textbox e2 "Enter a prompt for Gemini"',
    ].join('\n'),
};

export const claude = {
  fresh: (model = 'Model C') =>
    [
      'document "Claude"',
      button(1, `Model: ${model}`),
      '  textbox e2 "Write your prompt to Claude"',
      button(3, 'Send message', 'disabled'),
    ].join('\n'),
  answering: (model = 'Model C') =>
    [
      'document "Claude"',
      button(1, `Model: ${model}`),
      '  heading 2 "Claude responded: one moment"',
      '  Searching the web',
      button(3, 'Stop response'),
      '  textbox e2 "Write your prompt to Claude"',
    ].join('\n'),
  finished: ({ text, model = 'Model C', cited = [] }: Shown) =>
    [
      'document "Claude"',
      button(1, `Model: ${model}`),
      '  heading 2 "Claude responded: one moment"',
      ...(cited.length === 0 ? [] : ['  Searched the web']),
      ...words(text),
      ...links(20, cited),
      button(10, 'Copy'),
      '  textbox e2 "Write your prompt to Claude"',
    ].join('\n'),
  limited: () =>
    [
      'document "Claude"',
      "  You've hit your message limit until 5pm",
      '  textbox e2 "Write your prompt to Claude"',
    ].join('\n'),
};

/** The results page of Google in English, with an overview or without one. */
export const results = (overview: Shown | null) =>
  [
    'document "a question - Google Search"',
    ...(overview === null
      ? []
      : ['  heading 1 "AI Overview"', ...words(overview.text), ...links(20, overview.cited)]),
    '  heading 1 "Search Results"',
    '    link e70 "A result site.example https://site.example › page" -> https://site.example/page',
    '    link e71 "Another other.example https://other.example › page" -> https://other.example/page',
  ].join('\n');
