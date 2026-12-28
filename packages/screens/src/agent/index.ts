/** An agent in the page: the view, the intents, the marks and the bar. Chapter 01 section 11. */
export { barWords, LinkedBar, showingLevels } from './bar.tsx';
export { AgentProvider, useAgentPage, useAgentState } from './context.tsx';
export { ScrolledPage } from './layer.tsx';
export { lookAt, type PageContent, type PageControls } from './look.ts';
export { type HeldMark, type Mark, marksOnScreen } from './marks.ts';
export { type AgentLink, type AgentPage, type AgentState, createAgentPage, type PageHost } from './page.ts';
