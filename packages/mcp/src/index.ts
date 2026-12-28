/**
 * The library of both MCP servers: the tools, their answers and the protocol. It reaches the platform through
 * the `McpHost` it is given, and nothing else.
 */
export { type Image, outsideLabel, type ToolResult, toMcpResult } from './answers.ts';
export { levelReaches, nearest, nearestOperations } from './catalog.ts';
export { longestHoldSeconds } from './follow.ts';
export * from './host.ts';
export { instructionsFor, instructionsOf } from './instructions.ts';
export { createMcpEndpoint, createToolServer, type McpEndpoint, type McpOptions } from './server.ts';
export { linkTo, showFor } from './show.ts';
export {
  annotationsOf,
  defineTool,
  levelOf,
  namedOperations,
  type Tool,
  type ToolEffect,
  type ToolSet,
  type UsedOperations,
} from './tool.ts';
export { prefixes, problemsOf, reachesBrowserAct, toolsFor, toolsOf } from './tools/index.ts';
export { missedText, watchedEvents } from './tools/wait.ts';
