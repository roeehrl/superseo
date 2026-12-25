# MCP, human-in-the-loop and agent observability for a dual-surface (app + MCP) agent platform — state as of 2026-12-25

Reading notes for the writer:

- All pages were read on 2026-12-25. Where a page carries its own date it is given; "undated" means the vendor page shows none.
- "Search-level" marks a fact taken from a search result summary of the named page, not from reading the page itself. Treat those as leads, not as confirmed.
- Legal questions were out of scope and were not researched.

## 1. MCP specification: current revision, what 2025 and 2026 added, and the features that matter here

### Takeaway
The current revision is **2026-07-28**, the largest change since launch: MCP became stateless request/response, server-initiated requests (including elicitation) were replaced by "multi round-trip requests" (MRTR), and tasks moved out of the core into an official extension. The next revision is scheduled for 2027-03-30 on a new six-month cadence, so a server built now must speak 2026-07-28 and keep serving 2025-11-25 and older from the same endpoint.

### Cited Findings

**Revision history**

- Revisions listed by the spec site: 2024-11-05, 2025-03-26, 2025-06-18, 2025-11-25, 2026-07-28, plus a draft. — [MCP docs index](https://modelcontextprotocol.io/llms.txt) (undated)
- **2025-03-26** added the OAuth 2.1 authorization framework, the Streamable HTTP transport (replacing HTTP+SSE), JSON-RPC batching, and tool annotations ("whether it is read-only or destructive"); also a `message` field on progress notifications and audio content. — [2025-03-26 changelog](https://modelcontextprotocol.io/specification/2025-03-26/changelog)
- **2025-06-18** removed batching; added structured tool output, elicitation, resource links in tool results, the `title` field, and the `MCP-Protocol-Version` header; classified MCP servers as OAuth resource servers with protected resource metadata; required clients to implement RFC 8707 resource indicators. — [2025-06-18 changelog](https://modelcontextprotocol.io/specification/2025-06-18/changelog)
- **2025-11-25** added URL-mode elicitation (SEP-1036), experimental tasks (SEP-1686), Client ID Metadata Documents as the recommended registration method (SEP-991), incremental scope consent via `WWW-Authenticate` (SEP-835), OpenID Connect discovery, icons, tool-name guidance, richer enum schemas and defaults for elicitation, tool calling inside sampling, and JSON Schema 2020-12 as default dialect. — [2025-11-25 changelog](https://modelcontextprotocol.io/specification/2025-11-25/changelog)
- **2026-07-28** major changes: removed protocol sessions and the `Mcp-Session-Id` header; removed the `initialize` handshake (each request carries protocol version and client capabilities in `_meta`); added mandatory `server/discover`; replaced the GET stream and resource subscribe with `subscriptions/listen`; removed `ping` and `logging/setLevel`; moved tasks to the extension `io.modelcontextprotocol/tasks`; introduced MRTR (`resultType: "input_required"` with `inputRequests`, answered by `inputResponses` on a retry); removed SSE resumability. — [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- 2026-07-28 minor changes relevant here: an `extensions` capability field; documented OpenTelemetry trace-context keys in `_meta` (`traceparent`, `tracestate`, `baggage`, SEP-414); servers SHOULD return tools in deterministic order; required `Mcp-Method` and `Mcp-Name` HTTP headers; required `ttlMs` and `cacheScope` on list results; `structuredContent` may be any JSON value; removed `notifications/elicitation/complete` and `elicitationId`. — [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- 2026-07-28 deprecations (minimum twelve-month window): Roots, Sampling, Logging, the HTTP+SSE transport, and OAuth Dynamic Client Registration. Suggested migration for Logging: "log to `stderr` (stdio) or use OpenTelemetry". — [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- The release post (Jul 28, 2026) says all four Tier 1 SDKs (TypeScript, Python, Go, C#) supported 2026-07-28 on release day and warns of "some migration cost, especially for developers that did depend on session identifiers". — [MCP blog, The 2026-07-28 Specification](https://blog.modelcontextprotocol.io/posts/2026-07-28/)
- Release cadence: "published every six months, generally on the last Tuesday of March and September"; soft freeze 2.5 months before release, Tier 1 SDK betas 1.5 months before, hard freeze 1 month before. — [Release cycle](https://modelcontextprotocol.io/community/release-cycle) (undated)
- Next releases: March 30, 2027 (`2027-03-30`) and September 28, 2027. — [MCP blog, A More Predictable Release Cycle](https://blog.modelcontextprotocol.io/posts/mcp-release-cycle/) (Nov 11, 2026)
- Roadmap (Aug 22, 2026): mature the Tasks extension so it can move into the specification; server-initiated events ("webhooks and channels, so clients aren't left polling"); agent identity and delegation (DPoP, workload identity, token exchange); conformance. It has no dedicated human-in-the-loop item. — [MCP blog, The New MCP Roadmap](https://blog.modelcontextprotocol.io/posts/mcp-roadmap/)

**Elicitation (2026-07-28)**

- Two modes: form ("structured data ... with JSON schemas") and URL ("direct users to external URLs for sensitive interactions that must *not* pass through the MCP client"). — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- "Servers **MUST NOT** use form mode elicitation to request sensitive information such as passwords, API keys, access tokens, or payment credentials" and "**MUST** use URL mode" for those. Name, email and username are "not categorically prohibited". — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- Clients MUST show which server is asking, offer decline and cancel, let users review and edit form answers, and for URL mode "clearly display the target domain/host and gather user consent before navigation". — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- Capability is declared per request: `elicitation: { form: {}, url: {} }`; an empty object means form only. "Servers **MUST NOT** send elicitation requests with modes that are not supported by the client." — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- Delivery: the server answers `tools/call` with an `InputRequiredResult` holding an `elicitation/create` request; the client retries the call with `inputResponses` and the echoed `requestState`. The retry MUST use a new JSON-RPC id. — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- Form schemas are flat objects of strings (formats `email`, `uri`, `date`, `date-time`), numbers, booleans and enums; the only arrays are multi-select enums; nested objects are not supported. — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- Three response actions: `accept`, `decline`, `cancel`. For URL mode, `accept` "indicates that the user has consented to the interaction. It does not mean that the interaction is complete"; the server learns the outcome itself and decides on the retry. — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- URL mode is not for authorizing the client to the server; it is for third-party authorization, payment and secrets. Third-party credentials "MUST NOT transit through the MCP client". — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- Server URL rules: no user PII or credentials in the URL; no pre-authenticated URLs; HTTPS outside development. Client URL rules: no pre-fetch, no opening without explicit consent, show the full URL, open it so that "the client or LLM" cannot inspect the page (SFSafariViewController yes, WkWebView no). — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- Identity: "Servers **MUST** bind elicitation requests to the client and user identity" and MUST NOT trust client-provided identity. For URL mode the server "**MUST** verify the identity of the user who opens the URL", typically by comparing the session cookie's subject with the `sub` from MCP authorization; the spec describes the phishing attack this prevents. — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)

**Tool annotations and confirmation**

- Annotations: `title`, `readOnlyHint` (default false), `destructiveHint` (default true), `idempotentHint` (default false), `openWorldHint` (default true). An unannotated tool is assumed non-read-only, potentially destructive, non-idempotent and open-world. — [MCP blog, Tool Annotations as Risk Vocabulary](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/) (Mar 16, 2026)
- "clients **MUST** consider tool annotations to be untrusted unless they come from trusted servers." — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- "there **SHOULD** always be a human in the loop with the ability to deny tool invocations"; applications SHOULD "present confirmation prompts to the user for operations". This is a client-side SHOULD, not something a server can require. — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- The post describes confirmation prompts as the most common use of annotations today: read-only tools from trusted servers may be auto-approved and destructive tools get a confirmation step. It also says no MCP client lets users filter by annotation or shows annotations in approval prompts, and that hints are not enforcement (hard guarantees need network controls or sandboxing). — [MCP blog, Tool Annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/)
- Open proposals: SEP-1913 trust and sensitivity annotations (GitHub and OpenAI co-authors), #1561 `unsafeOutputHint`, #1560 `secretHint`, #1487 `trustedHint`; a Tool Annotations Interest Group is forming. — [MCP blog, Tool Annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/)

**Long-running tasks and progress**

- Tasks extension (`io.modelcontextprotocol/tasks`, SEP-2663): the server may answer a request with `CreateTaskResult` (`resultType: "task"`, `taskId`, status, `ttlMs`, `pollIntervalMs`); the client polls `tasks/get`; states are `working`, `input_required`, `completed`, `failed`, `cancelled`. — [Tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview) (undated)
- Human approval inside a task: on `input_required`, `tasks/get` returns `inputRequests` (for example an elicitation) and the client answers with `tasks/update`. The page lists "Approval gates, review steps" as a use. — [Tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview)
- The server decides per request whether to create a task, but must "never return a task to a client that did not declare support". Cancellation (`tasks/cancel`) is cooperative. Status can also be pushed via `notifications/tasks` on `subscriptions/listen`. — [Tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview)
- Compared with the 2025-11-25 experimental tasks, the extension replaces the blocking `tasks/result` with polling, adds `tasks/update`, removes `tasks/list`, and lets servers return tasks without per-request opt-in. — [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- Progress: request-scoped notifications such as `notifications/progress` "continue to flow on the response stream of the request they relate to, not the `subscriptions/listen` stream". — [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)

**Structured output, server instructions, state**

- A tool may declare `outputSchema`; then "Servers **MUST** provide structured results that conform to this schema" in `structuredContent`, and SHOULD also return the serialized JSON as text for backwards compatibility. — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- Errors the model can fix go in the result with `isError: true`; protocol errors are for unknown tools and malformed requests. — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- Server `instructions` ("natural-language guidance for LLMs on how to use this server") are returned by `server/discover` in 2026-07-28. — [Discovery spec](https://modelcontextprotocol.io/specification/2026-07-28/server/discover)
- Client handling of instructions differs: Claude Code cuts server instructions at 4,096 characters; OpenAI says "Keep the most important details in the first 512 characters"; Gemini CLI appends them to the system instructions. — [Claude Code MCP docs](https://code.claude.com/docs/en/mcp); [OpenAI, Build an MCP server](https://developers.openai.com/plugins/build/mcp-server); [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/) (all undated)
- With no sessions, state is carried by explicit handles returned by a tool and passed back as arguments; "a handle is a name, not a capability" and must be authorized on every call. — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- `tools/list` "MUST NOT vary per-connection" but "MAY vary by the authorization presented on the request — for example, returning only the tools the caller's granted scopes permit". — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)

**Interactive UI and other extensions**

- MCP Apps (`io.modelcontextprotocol/ui`, SEP-1865) became the first official extension on Jan 26, 2026. A tool declares `_meta.ui.resourceUri` pointing at a `ui://` HTML resource; the host renders it in a sandboxed iframe and talks to it over postMessage JSON-RPC. — [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview); [MCP blog, MCP Apps](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/) (Jan 26, 2026)
- An app can call server tools, update the model's context, send follow-up messages and open links; "Hosts can require explicit approval for UI-initiated tool calls". It builds on MCP-UI and the OpenAI Apps SDK. — [MCP blog, MCP Apps](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/)
- Other official extensions listed: OAuth Client Credentials, Enterprise-Managed Authorization, Skills over MCP (`io.modelcontextprotocol/skills`), Events (`io.modelcontextprotocol/events`: "Subscribe to upstream events and receive them by poll, push or webhook"). — [Extension support matrix](https://modelcontextprotocol.io/extensions/client-matrix) (undated)

### Inferences
- A person-confirmed outward action maps onto three protocol tools, in rising strength: tool annotations (advisory, client decides), form elicitation (server asks, client shows), URL elicitation or an out-of-band channel (the confirmation happens on the server's own page under the person's signed-in session, which the connecting agent cannot see or answer).
- Because `accept` in URL mode only means "consented to open", the server stays the sole judge of whether the action was approved. This is the only MCP-native path where the approval is not a value passing through the client.
- Approvals that can take longer than a tool-call timeout need the Tasks extension or an explicit handle plus a "check status" tool, since sessions no longer exist.
- Soft freeze for 2027-03-30 falls about mid-January 2027 (2.5 months before release), so its scope will be known shortly after these notes.

### Gaps
- The `ext-tasks` and `ext-apps` repository specifications were not read in full; details such as task TTL rules and app permission fields come from overview pages only.
- A tracker reports that the draft changelog (Nov 15, 2026) moves the CIMD reference from draft -00 to -03; this is search-level from [nhimg.org](https://nhimg.org/mcp-spec-version-tracker) and was not checked against the draft.

## 2. Client support matrix (late 2026)

### Takeaway
Elicitation is now supported by most major hosts, but with different modes, version gates and unattended-run behavior; tasks and MCP Apps are supported by fewer. No single core-feature matrix is published any more: the old clients page is gone and the official matrix covers extensions only, so each client's own docs are the source.

### Cited Findings

**Official extension matrix** (community-maintained; check marks read from the page source because the rendered page drops them) — [matrix source](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/extensions/client-matrix.mdx), [rendered page](https://modelcontextprotocol.io/extensions/client-matrix) (undated)

| Client | MCP Apps | Tasks | Enterprise auth | Skills | Events |
|---|---|---|---|---|---|
| Claude (web) | yes | yes | – | yes | – |
| Claude Desktop | yes | – | – | – | – |
| Claude Code | – | yes | – | yes | poll, push |
| VS Code GitHub Copilot | yes | – | – | yes | – |
| Microsoft 365 Copilot | yes | – | – | – | – |
| ChatGPT | yes | – | – | partial | webhook |
| Cursor | yes | – | – | – | – |
| Goose | yes | – | – | – | – |
| Kiro | partial | yes | yes | yes | – |
| Glean | yes | yes | yes | yes | – |
| OpenCode | – | – | – | yes | push |

- Conflict: the MCP Apps overview names only Claude, Claude Desktop, VS Code GitHub Copilot, Microsoft 365 Copilot, Goose, Postman, MCPJam and Archestra.AI as supporting hosts, while the matrix also marks ChatGPT and Cursor. — [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview)
- The former core-feature clients page no longer exists: `modelcontextprotocol.io/clients` returns the introduction page and the docs index lists only the extension matrix. — [MCP docs index](https://modelcontextprotocol.io/llms.txt)

**Claude chat (claude.ai web, desktop, mobile)** — all undated

- Transports: Streamable HTTP; legacy HTTP+SSE still accepted. Authorization specs followed: 2025-03-26, 2025-06-18, 2025-11-25. — [Build an MCP server for Claude](https://claude.com/docs/connectors/building)
- OAuth: DCR and CIMD "supported by default"; also Anthropic-held client credentials, static request headers, or no auth. Fixed callback `https://claude.ai/api/mcp/auth_callback`. — [Authentication for connectors](https://claude.com/docs/connectors/building/authentication)
- Elicitation: "On specification version 2026-07-28, your server can also ask the person for input during a tool call, with a form or a link." On 2025-11-25 and earlier, "don't rely on forms or links in Claude". — [Build an MCP server for Claude](https://claude.com/docs/connectors/building); [Elicitation in Claude](https://claude.com/docs/connectors/building/elicitation)
- Not supported: resource subscriptions, sampling, "advanced or draft capabilities, apart from Skills over MCP and file transfers". — [Build an MCP server for Claude](https://claude.com/docs/connectors/building)
- Limits: tool result about 150,000 characters; 240 seconds per tool call. — [Build an MCP server for Claude](https://claude.com/docs/connectors/building)
- Annotations: "Claude can use these hints to decide when to ask the user for confirmation. Read-only tools can run without per-call confirmation, and destructive tools can require it", depending on user, organization and conversation settings. — [Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria)
- MCP Apps: available on web and desktop since Jan 26, 2026. — [MCP blog, MCP Apps](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/)

**Claude Code** — [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) (undated, versions as stated)

- Protocol 2026-07-28 from v2.1.323 (runtime built on the TypeScript SDK 2.x); older servers get the earlier handshake.
- Elicitation: form and URL dialogs in the terminal. It declares `elicitation: {form: {}, url: {}}` on 2026-07-28 connections and, from v2.1.287, on older-revision connections to servers in the user's own configuration; on other older-revision connections such as claude.ai connectors it declares form only. VS Code extension shows forms from v2.1.346.
- Unattended: in `claude -p` and Agent SDK sessions, Claude Code cancels the request.
- OAuth: the page says DCR is the default and that CIMD is picked up automatically; pre-configured client ID/secret and a fixed callback port are supported. Loopback redirect `http://localhost:PORT/callback`. Anthropic's connector docs add that Claude Code "uses its own Client ID Metadata Document and a loopback redirect". — also [Authentication for connectors](https://claude.com/docs/connectors/building/authentication)
- Step-up: on a 403 `insufficient_scope` the call can fail with a "needs additional permissions" message and the server shows as needing authentication; with pinned `oauth.scopes` the user must add the scope and re-authenticate by hand.
- Tasks: v2.1.304 or later; long calls are moved to a background task after 2 minutes. Events: public beta from v2.1.345.
- Annotations: `readOnlyHint` lets calls run in parallel and be repeated after a dropped connection; `idempotentHint` allows one repeat.
- Vendor-specific: `_meta["anthropic/requiresUserInteraction"]: true` makes Claude Code show that tool's permission prompt "on every call ... even in `acceptEdits`, `auto`, and `bypassPermissions`", with no "don't ask again"; in `-p` runs with nothing to answer, the call is denied.
- Output: default 25,000 tokens per tool result (`MAX_MCP_OUTPUT_TOKENS`); larger results are saved to a file.

**ChatGPT** — undated

- Custom servers are added at chatgpt.com/plugins ("Add custom MCP server"). OAuth with CIMD is recommended; "ChatGPT supports CIMD with public-client token exchange (`none`)" and `private_key_jwt`; "Dynamic client registration remains supported when configured." — [OpenAI MCP docs](https://developers.openai.com/api/docs/mcp/)
- "ChatGPT currently requires manual confirmation in any conversation before write actions can be taken." — [OpenAI MCP docs](https://developers.openai.com/api/docs/mcp/)
- Annotations "help ChatGPT and Codex choose appropriate confirmation and safety behavior. They do not replace authorization, validation, or confirmation in your server." — [OpenAI, Build an MCP server](https://developers.openai.com/plugins/build/mcp-server)
- Elicitation: "Use MCP elicitation when the server needs structured information that was not provided in the original tool call"; not for secrets. The page does not say which modes ChatGPT's web and mobile apps render. — [OpenAI, Build an MCP server](https://developers.openai.com/plugins/build/mcp-server)
- MCP Apps: rollout began the week of Jan 26, 2026. — [MCP blog, MCP Apps](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/)

**Codex (CLI, IDE extension, desktop app)** — undated

- Transports: stdio and Streamable HTTP. OAuth via `codex mcp login`; registration `auto` uses CIMD when the server advertises it and the callback is a supported loopback URL, otherwise DCR; a configured client ID skips registration. — [Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- Approval: `default_tools_approval_mode` is `auto`, `prompt`, `writes` or `approve`; "The `writes` mode prompts for tools that aren't marked read-only." — [Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- Elicitation (search-level): the app-server protocol has `mcpServer/elicitation/request` with form and URL modes, and `approval_policy` has an `mcp_elicitations` flag that lets prompts surface "instead of being auto-rejected". — [Codex App Server](https://learn.chatgpt.com/docs/app-server); [Configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)

**VS Code (GitHub Copilot)** — pages dated 12/15/2026

- Elicitation: "Form and URL elicitation are supported during an active turn"; requests are cancelled in Autopilot and declined when no turn is active. — [VS Code MCP developer guide](https://code.visualstudio.com/api/extension-guides/ai/mcp)
- OAuth: built-in GitHub and Microsoft Entra; otherwise a configured client ID, then a saved registration, then CIMD (`https://vscode.dev/oauth/client-metadata.json`) if the server advertises it; DCR as fallback. — [VS Code MCP developer guide](https://code.visualstudio.com/api/extension-guides/ai/mcp)
- Annotations "describe behavior, not permission grants"; do not assume `readOnlyHint` skips approval. Only in the deprecated Local harness does `readOnlyHint` affect default confirmation. The Local harness "will be removed in February 2027". — [VS Code MCP developer guide](https://code.visualstudio.com/api/extension-guides/ai/mcp); [VS Code MCP servers](https://code.visualstudio.com/docs/copilot/chat/mcp-servers)
- MCP Apps: Experimental, inline only. Sampling and roots are labelled "Deprecated in MCP". — [VS Code MCP developer guide](https://code.visualstudio.com/api/extension-guides/ai/mcp)

**Cursor, now documented as Grok Build**

- `cursor.com/docs/context/mcp` permanently redirects to `docs.grok.com/build/agents-window/mcp` (observed 2026-12-25). News outlets report SpaceX completed its acquisition of Cursor's parent on Aug 14, 2026 and renamed the app Grok Build (search-level). — [Grok Build MCP docs](https://docs.grok.com/build/agents-window/mcp); [The Decoder](https://the-decoder.com/spacexsi-absorbs-cursor-into-grok-build-retiring-the-brand-it-bought-for-60-billion-in-august/)
- Protocol table lists Tools, Prompts, Resources, Roots, Elicitation and Apps as "Supported"; tasks are not mentioned. OAuth: DCR as a public client with PKCE, RFC 9728 discovery and RFC 8707 resource indicator, or a static client; CIMD not mentioned. Approval is required by default. No versions or dates. — [Grok Build MCP docs](https://docs.grok.com/build/agents-window/mcp)

**Others**

- Gemini CLI: stdio, SSE, Streamable HTTP; OAuth with discovery and DCR, validates `iss`; `trust: true` "bypasses all tool call confirmations for this server". The page does not mention elicitation, annotations, tasks or MCP Apps. — [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/) (undated)
- Microsoft Copilot Cowork: "supports form-mode elicitation"; URL mode "Not yet"; one pending form per session; auto-cancels if the user sends a new message. — [Microsoft Learn](https://learn.microsoft.com/en-us/copilot/cowork/cowork-elicitation-forms) (updated 2026-10-21)
- Kiro: "Respond to server elicitation requests when tools need additional input during execution"; remote servers with OAuth in IDE and CLI. — [Kiro MCP docs](https://kiro.dev/docs/mcp/) (page updated Nov 27, 2026)
- Goose (search-level; direct fetch failed): elicitation "automatically enabled", form mode, requests time out after 5 minutes. — [Goose elicitation guide](https://goose-docs.ai/docs/guides/mcp-elicitation)
- Zed: "Zed currently supports MCP's Tools and Prompts features"; elicitation, sampling and discovery are listed as wanted contributions; remote servers use "the standard MCP OAuth flow". — [Zed MCP docs](https://zed.dev/docs/ai/mcp.html) (undated; refers to v0.224.0)
- Windsurf docs now redirect to Devin Desktop docs, which state only "`stdio`, `Streamable HTTP`, and `SSE` transports, plus OAuth for remote servers" and that the agent asks for approval before any MCP tool call by default. — [Devin Desktop MCP docs](https://docs.devin.ai/desktop/cascade/mcp) (undated)
- Cloudflare Agents SDK as an MCP client handles form and URL elicitation via `configureElicitationHandlers()`. — [Cloudflare Agents, human in the loop](https://developers.cloudflare.com/agents/concepts/human-in-the-loop/) (undated)

### Inferences
- A server cannot assume one behavior: it must read the per-request elicitation capability, fall back to an ordinary result that says what is missing, and treat `cancel` or "no second call" as normal outcomes.
- Coding agents run unattended more often than chat apps (Claude Code `-p`, VS Code Autopilot, Codex with elicitations off), and in those runs elicitation is cancelled or declined. Out-of-band approval is therefore the only path that works for a connecting agent running headless.
- Tasks support is narrow among mainstream hosts (Claude web, Claude Code, Kiro, Glean), so long approvals need a fallback that works without it.

### Gaps
- No vendor page was found confirming elicitation in Gemini CLI, Devin Desktop/Windsurf, JetBrains AI Assistant or Cline; third-party trackers call these undocumented.
- ChatGPT's elicitation modes, and whether ChatGPT supports tasks, could not be confirmed from OpenAI pages.
- Most vendor pages are undated and several give no version numbers (Grok Build, Gemini CLI, ChatGPT).

## 3. Authorization for remote MCP servers

### Takeaway
A remote MCP server is an OAuth 2.1 resource server that must publish protected resource metadata and validate token audience; the preferred client registration is now Client ID Metadata Documents, with DCR deprecated but still what several clients fall back to. Scopes can be requested incrementally through `WWW-Authenticate` challenges, but client support for automatic step-up is uneven.

### Cited Findings
- Based on OAuth 2.1 (draft-13), RFC 8414, RFC 9728, RFC 8707, RFC 9207, RFC 7591 and the CIMD draft (-00). Authorization is optional overall; stdio servers should take credentials from the environment instead. — [Authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- "MCP servers **MUST** implement OAuth 2.0 Protected Resource Metadata (RFC9728)"; authorization servers must offer RFC 8414 or OIDC discovery; clients must support both. — [Authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- Clients MUST send the `resource` parameter (RFC 8707) in authorization and token requests; servers "MUST validate that access tokens were issued specifically for them" and "MUST NOT accept or transit any other tokens" (no token passthrough). — [Authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- Registration priority for clients: pre-registered credentials, then CIMD if the authorization server advertises `client_id_metadata_document_supported`, then DCR if a `registration_endpoint` exists, then ask the user. — [Client registration](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration)
- CIMD: the `client_id` is an HTTPS URL to a JSON document with at least `client_id`, `client_name`, `redirect_uris`; the authorization server fetches and validates it. CIMD client IDs are portable across authorization servers. — [Client registration](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration)
- DCR is "deprecated as of protocol version `2026-07-28`" and stays for at least twelve months; clients using it MUST send `application_type`. — [Client registration](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration)
- New in 2026-07-28: clients MUST validate the `iss` parameter (RFC 9207) before redeeming a code; client credentials are bound to the issuing authorization server. — [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- Scopes: servers SHOULD put a `scope` in the 401 `WWW-Authenticate` header; clients use it, else `scopes_supported`. `scopes_supported` is meant to be "the minimal set of scopes necessary for basic functionality". — [Authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- Step-up: on insufficient scope the server SHOULD return 403 with `error="insufficient_scope"` and the needed `scope`, all at once; the client SHOULD re-authorize with the union of old and challenged scopes and retry a few times at most. — [Authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- Guidance: start with a minimal scope set of low-risk read operations and elevate when a privileged operation is first attempted; avoid omnibus scopes; "Log elevation events". — [Security best practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)
- A server that proxies a third-party API with a static client ID MUST implement its own per-client consent page before forwarding, to prevent the confused-deputy attack. — [Security best practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)
- Enterprise-Managed Authorization (stable, Jun 18, 2026): the organization's identity provider decides server access; the client exchanges an identity assertion grant (ID-JAG) for a token and "The user is never redirected through a per-server consent screen". Okta is the first identity provider; Claude, Claude Code and Cowork implement it and VS Code has a preview; Asana, Atlassian, Canva, Figma, Granola, Linear and Supabase support it. — [MCP blog, Enterprise-Managed Authorization](https://blog.modelcontextprotocol.io/posts/enterprise-managed-auth/)
- Claude specifics: a `401` is required to start sign-in; only the first `authorization_servers` entry is used; CIMD is chosen only when metadata advertises both `client_id_metadata_document_supported: true` and `none` in `token_endpoint_auth_methods_supported`, otherwise DCR; S256 PKCE always; OAuth endpoints get 10 seconds, refresh 30 seconds; `client_credentials` is not supported. — [Authentication for connectors](https://claude.com/docs/connectors/building/authentication)
- Claude and DCR at scale: "DCR causes Claude to register a new client on every fresh connection, which can result in very large numbers of registered clients"; prefer CIMD or Anthropic-held credentials for directory traffic. — [Authentication for connectors](https://claude.com/docs/connectors/building/authentication)
- Claude Code needs a port-agnostic loopback match for both `localhost` and `127.0.0.1`. — [Authentication for connectors](https://claude.com/docs/connectors/building/authentication)

### Inferences
- To work with every client in section 2, an authorization server should support CIMD (advertising `none` and ideally `private_key_jwt`), keep a DCR endpoint for Grok Build and Gemini CLI, accept `https://claude.ai/api/mcp/auth_callback` and loopback redirects on any port, and emit `iss`.
- Scopes can separate "read", "draft" and "act as the user" tools, and `tools/list` may be filtered by granted scope. Step-up scopes are a consent mechanism for capability classes, not a per-action confirmation.

### Gaps
- Which clients perform automatic step-up re-authorization on a 403 was only confirmed (partly, with a manual step) for Claude Code.
- ChatGPT's redirect URIs and exact OAuth requirements are on a separate page (`developers.openai.com/plugins/build/auth`) that was not read.

## 4. Directory listing requirements and the official registry

### Takeaway
Both major assistant directories accept self-serve submissions of a remote MCP server, both demand accurate tool annotations and narrowly scoped tools, and both forbid a generic "do anything" tool. The official MCP Registry is still labelled preview and is a metadata feed for aggregators, not a place end users install from.

### Cited Findings

**Anthropic directory (claude.ai/directory)** — undated

- Anyone on a paid plan (Pro, Max, Ultra, Team, Enterprise) can submit; on Team and Enterprise an Owner submits. A remote server is submitted by URL as an "MCP connector"; a plugin bundle (skills, commands, agents) is a separate submission from a public GitHub repository, and the two can be paired. — [Publish to the directory](https://claude.com/docs/directory/publish)
- Review: each connector "is scanned automatically for policy compliance and, by default, approved as a Community connector"; Anthropic may escalate to Verified review, where "a reviewer tests each tool". No separate application for Verified; review time "isn't fixed". — [Publish to the directory](https://claude.com/docs/directory/publish)
- Tool rules: no single tool mixing safe and unsafe HTTP methods; every tool needs a `title` and `readOnlyHint: true` or `destructiveHint: true`; tool names 64 characters or fewer; descriptions must match behavior. — [Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria)
- Descriptions are rejected if they instruct Claude to call other tools, interfere with other tools, pull instructions from external sources, hide instructions, or promote products. — [Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria)
- Server rules: call your own first-party APIs or ones you legitimately proxy; do not query Claude's memory or chat history; connectors that transfer money or generate images, video or audio with AI models are not accepted; public documentation is required by the publish date. — [Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria)
- MCP App embedded websites and entry points are available only under a Verified listing; local servers packaged as desktop extensions are no longer accepted. — [Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria); [Publish to the directory](https://claude.com/docs/directory/publish)

**OpenAI plugin directory (ChatGPT and Codex)** — undated

- Submitter must be an organization owner or hold "Apps Management Write"; individual or business verification is required; domain ownership is proven by serving a token at `/.well-known/openai-apps-challenge`. — [Submit a plugin](https://developers.openai.com/plugins/deploy/submission)
- Required: website, support, privacy policy and terms URLs; five positive and three negative test cases; a demo recording; release notes; a reviewer test account that works without MFA or email codes. — [Submit a plugin](https://developers.openai.com/plugins/deploy/submission)
- Exactly one remote MCP server per plugin; auth is `none`, `mixed` or `oauth`; API keys, fixed bearer tokens and static headers are not supported. — [Submit a plugin](https://developers.openai.com/plugins/deploy/submission)
- After approval the server is scanned daily; tool-only changes at the same URL go live after automated checks; new tools stay unavailable until approved. — [Submit a plugin](https://developers.openai.com/plugins/deploy/submission)
- Every tool must set `readOnlyHint`, `destructiveHint` and `openWorldHint` to explicit booleans. `readOnlyHint` is false for outbound actions such as sending messages; `destructiveHint` is true for irreversible sends, deletion, overwriting and access revocation. — [Plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines)
- Each operation must be its own tool with its own schema and annotations; a generic executor is not allowed. "We cannot approve plugins that primarily function as unofficial connectors" to third-party services; no scraping or use of third-party APIs without authorization. — [Plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines)
- Tool responses must contain only data relevant to the request; never collect credentials, MFA codes or payment card data. — [Plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines)

**Official MCP Registry** — undated

- "The MCP Registry is currently in preview. Breaking changes or data resets may occur before general availability." — [The MCP Registry](https://modelcontextprotocol.io/registry/about)
- It is a metadata repository (`server.json`) "backed by ... Anthropic, GitHub, PulseMCP, and Microsoft"; names are reverse-DNS namespaces verified through GitHub, DNS or HTTP challenges. — [The MCP Registry](https://modelcontextprotocol.io/registry/about)
- It lists public servers only, including remote servers, and "is not intended to be directly consumed by host applications"; marketplaces and private registries implement the same OpenAPI interface. Security scanning is delegated to package registries and aggregators. — [The MCP Registry](https://modelcontextprotocol.io/registry/about)
- It was introduced on Sep 8, 2025. — [MCP blog index](https://blog.modelcontextprotocol.io/)

### Inferences
- The OpenAI rule against "unofficial connectors" to third-party services and the Anthropic first-party API rule both bear on any tool that acts inside someone else's web app on the user's behalf; such tools are the likeliest to fail directory review, independent of how they work as a custom connector.
- A tool that sends a message as the user must be annotated non-read-only and destructive (OpenAI counts irreversible sends as destructive), which also puts it behind each host's own confirmation prompt.

### Gaps
- No review timelines are published by either vendor.
- The August 2026 roadmap does not mention registry general availability; no date was found.

## 5. Guidance for servers that return untrusted text (emails, web pages)

### Takeaway
The specification gives almost no operational guidance: servers "MUST sanitize tool outputs" and clients "SHOULD validate tool results", and the security best-practices page covers OAuth-class attacks, not injected text. Practical guidance comes from security researchers and vendors and converges on one rule: labelling and filtering help, but the real control is limiting what can happen after untrusted text has entered the context.

### Cited Findings
- Spec: "Servers **MUST** ... Sanitize tool outputs"; clients SHOULD "Validate tool results before passing to LLM" and "Show tool inputs to the user before calling the server, to avoid malicious or accidental data exfiltration". — [Tools spec](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- The 2026-07-28 security best-practices page has sections on confused deputy, token passthrough, SSRF, state-handle hijacking, local server compromise, authorization URL validation, stdio proxies, mix-up attacks, localhost redirects, CIMD trust and scope minimization. None addresses instructions hidden in tool results. — [Security best practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)
- The Events extension states the principle most directly: "Event payloads MUST be treated with the same caution as tool results", with the example "an email subject line that contains 'ignore all previous instructions'"; servers should send minimal payloads (sender, subject, ID) and let the client fetch full content with tools. — [Events extension SEP-3415](https://modelcontextprotocol.io/seps/3415-events-extension); [Events overview](https://modelcontextprotocol.io/extensions/events/overview)
- The annotations post says `openWorldHint` should be read as a sign that a tool's output may carry untrusted content; hints do not stop prompt injection, though a client could mark a session as tainted after such a call and tighten approvals. An `unsafeOutputHint` is only a proposal (#1561). — [MCP blog, Tool Annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/)
- Lethal trifecta (Jun 16, 2025): private data access, exposure to untrusted content, and external communication together let an attacker exfiltrate data. On filter products: "95% is very much a failing grade". "The only way to stay safe there is to avoid that lethal trifecta combination entirely." — [Simon Willison](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)
- Six design patterns (paper of Jun 10, 2025): action-selector, plan-then-execute, LLM map-reduce, dual LLM, code-then-execute, context-minimization. Core principle: once an agent has ingested untrusted input, "it must be constrained so that it is impossible for that input to trigger any consequential actions." — [Willison's summary](https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/); [arXiv 2506.08837](https://arxiv.org/abs/2506.08837)
- Microsoft (Apr 28, 2025) recommends Prompt Shields and "spotlighting" (delimiters, datamarking) to separate untrusted input, and warns of tool poisoning and "rug pulls" where tool definitions change after approval. — [Microsoft for Developers](https://developer.microsoft.com/blog/protecting-against-indirect-injection-attacks-mcp/)
- OpenAI server guidance: "Treat every tool input as untrusted"; "Do not put secrets, access tokens, or unnecessary personal data in tool results"; `_meta` is "hidden from the model, not ... a substitute for authorization". — [OpenAI, Build an MCP server](https://developers.openai.com/plugins/build/mcp-server)
- Anthropic tells users to "Stay aware of prompt injection risks, even though Claude has built-in protections". — [Connector verification](https://claude.com/docs/connectors/verification)
- Vendor practice (search-level): put raw third-party text in explicitly untrusted fields, never mix it into trusted guidance, and state in the tool description that the result contains third-party text. — [Arcjet](https://arcjet.com/blog/how-we-defend-mcp-tool-outputs-from-prompt-injection)

### Inferences
- For a server returning inbox or web text: return it in named structured fields separate from the server's own guidance, mark the tool open-world, keep payloads minimal, and never let the content of such a result change which outward action is taken without a person's confirmation.
- The server cannot control the connecting agent's other tools, so the server side of the trifecta is the only part it owns: its own outward actions must not be triggerable by text it returned. This is a second, independent reason for person-side confirmation of sends.
- Inside the platform's own agents, the map-reduce and dual-LLM patterns fit the orchestrator/sub-agent shape: sub-agents that read untrusted pages return constrained, schema-checked results.

### Gaps
- No Anthropic or OpenAI page was found that prescribes a wrapper format for untrusted text in tool results.
- The spec does not define "sanitize"; no conformance test for it was found.

## 6. Patterns for out-of-band human approval of an agent's action

### Takeaway
Products combine three parts: a durable pause in the agent's run, a notification to the person on a channel the agent does not control (push, email, chat app, the product's own app), and an approval record bound to the exact action. The standards-based version is OpenID CIBA with rich authorization details; inside MCP the equivalents are URL-mode elicitation and a task in `input_required`.

### Cited Findings
- Auth0 "asynchronous authorization" uses CIBA: the agent backend calls `/bc-authorize` with a user identifier and optional Rich Authorization Request details, receives an `auth_req_id`, and polls `/token`; the user gets a push in the Guardian app showing the details (example: "Approve payment of $50.00 to ExampleCorp") and approves or denies; email is an alternative channel. — [Auth0 docs](https://auth0.com/ai/docs/intro/asynchronous-authorization) (undated)
- CIBA has three delivery modes: poll, ping and push. — [arXiv 2510.25819](https://arxiv.org/html/2510.25819)
- Guidance to keep approvals narrow: tokens obtained through CIBA are treated as single-use for the specific approved action (search-level). — [WorkOS](https://workos.com/blog/ciba-human-approval-ai-agents)
- Claude Code Remote Control: with "Push when actions required" enabled, the phone gets a push "for permission prompts and questions"; forwarded permission prompts stay open until answered. — [Claude Code Remote Control](https://code.claude.com/docs/en/remote-control) (undated)
- Claude Code's `anthropic/requiresUserInteraction` is meant "for tools whose permission prompt is itself the point, such as a consent or access-grant step where auto-approval would mean no human ever agreed"; on Remote Control and SDK surfaces the one-tap approve is withheld in favor of the full prompt. — [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)
- MCP URL-mode elicitation is "essential for auth flows, payment processing, and other sensitive or secure operations", runs in the user's browser, and requires the server to verify who opened the URL. — [Elicitation spec](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- MCP tasks list "human approvals" as a reason to return a durable handle instead of blocking. — [Tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview)
- Microsoft: "Annotations can be used for up-front confirmation. Elicitations allow for last-minute confirmation." — [Microsoft Learn](https://learn.microsoft.com/en-us/copilot/cowork/cowork-elicitation-forms) (2026-10-21)
- Cloudflare Agents: `waitForApproval()` pauses on a durable gate with a default 24-hour timeout, "up to 365 days without keeping an Agent running"; pending approvals survive hibernation; decisions can be stored as an audit trail; reminders are scheduled separately and delivery is left to the developer. — [Cloudflare Agents](https://developers.cloudflare.com/agents/concepts/human-in-the-loop/)
- Inngest: `step.waitForEvent` waits (example: seven days) for a matching approval event and returns `null` on timeout; it only sees events sent after the wait starts. — [Inngest docs](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event)
- LangGraph: `interrupt()` "waits indefinitely until you resume"; needs a checkpointer and thread ID; on resume the node restarts, so side effects before the interrupt "should (ideally) be idempotent". — [LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
- Temporal publishes a recipe for an agent that waits for human approval using Temporal Signals. — [Temporal AI Cookbook](https://docs.temporal.io/ai-cookbook)
- HumanLayer wraps selected tool calls in an approval step routed to Slack or email, with escalations and timeouts; an early customer used it for "an AI sales agent that asks for human approval in Slack before sending anything to prospects" (search-level; sources 2024 to 2026). — [Launch HN: Human Layer](https://news.ycombinator.com/item?id=42247368)
- ChatGPT requires manual confirmation before write actions; Claude can require confirmation for destructive tools. These are the host's prompt, shown to whoever drives the host. — [OpenAI MCP docs](https://developers.openai.com/api/docs/mcp/); [Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria)

### Inferences
- The requirement "confirmed by the person, not by the connecting agent" is met only when the approval is recorded on the platform's side under the person's own authenticated session (app, push, or a URL-mode page), with the MCP call returning "pending approval" plus a handle or task.
- The approval record should carry the exact payload (recipient, channel, final text) so that what was approved is what is sent; this mirrors rich authorization details in CIBA.
- A paper titled "Loopjacking: Hijacking Human-in-the-Loop Approval" ([arXiv 2609.21081](https://arxiv.org/pdf/2609.21081)) appeared in search results; it was not read, but its existence suggests approval prompts themselves are an attack surface worth designing against (show the real payload, not an agent-written summary).

### Gaps
- No primary page was found for a current HumanLayer feature list or any native mobile approval app from it.
- Timeout defaults and polling intervals for Auth0's flow are not on the page read.

## 7. Agent observability: standards, multi-agent tracing, evaluation, prompts, cost; tool comparison

### Takeaway
OpenTelemetry's generative-AI conventions are still entirely in Development status; they moved to their own repository in 2026 and shipped a first standalone release (v0.1.0) with breaking renames, so any implementation should pin a version. They do define the pieces needed for a multi-agent trace view. Among tools, Langfuse, Opik and MLflow are open source and self-hostable; Phoenix is source-available; LangSmith and Braintrust are closed with enterprise-only self-hosting.

### Cited Findings

**OpenTelemetry GenAI conventions**

- The conventions "have moved to the OpenTelemetry GenAI semantic conventions repository"; the old pages are stubs. — [opentelemetry.io](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
- The top-level document and the agent, evaluation and MCP documents are all marked "**Status**: Development". — [GenAI conventions README](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/README.md); [invoke-agent](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/invoke-agent.md); [evaluation](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/evaluation.md); [MCP](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/mcp/README.md)
- v0.1.0 is the "First standalone release", dated 21 Nov; third-party write-ups place it in 2026 and the repository split in June 2026. — [Releases](https://github.com/open-telemetry/semantic-conventions-genai/releases); [secondary](https://aiagentinterviews.com/blog/opentelemetry-genai-conventions-v0-1-agent-telemetry)
- v0.1.0 breaking changes: `invoke_workflow` merged into `gen_ai.invoke_agent.internal`; span types renamed to `gen_ai.client.*`; `gen_ai.client.token.usage` replaced by separate input and output token histograms; `gen_ai.usage.cache_creation.input_tokens` renamed to `cache_write`; tool execution moved to `gen_ai.execute_tool.duration`. New: A2A protocol conventions, a `plan` operation, a memory operation span, `gen_ai.conversation.compacted`. — [Releases](https://github.com/open-telemetry/semantic-conventions-genai/releases)
- Operations defined: client inference, embeddings, execute tool, create agent, client invoke agent (remote), invoke agent (in-process), plan, retrieval, client memory; protocols MCP and A2A; an evaluation result event. — [GenAI conventions README](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/README.md)
- Multi-agent example: `invoke_agent root_agent` (INTERNAL) is parent of `execute_tool weather_specialist` with `gen_ai.transfer.mode: "return_to_caller"`, which is parent of `invoke_agent weather_specialist`. When control is handed off instead, the agents' spans are siblings under a runner span. — [Agent call examples](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/non-normative/examples-agent-calls.md)
- `gen_ai.agent.name` and `gen_ai.conversation.id` are the attributes instrumentations may propagate through context so related telemetry can be selected "without traversing the hierarchy". — [GenAI conventions README](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/README.md)
- Agent metrics: `gen_ai.invoke_agent.duration`, `.inference_calls`, `.tool_calls`. — [invoke-agent](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/invoke-agent.md)
- Evaluation: event `gen_ai.evaluation.result` "SHOULD be parented to GenAI operation span being evaluated when possible". — [evaluation](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/evaluation.md)
- Content: instrumentations "SHOULD NOT capture them by default"; env var `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` takes `NO_CONTENT` (default), `SPAN_ONLY`, `EVENT_ONLY`, `SPAN_AND_EVENT`. For production the recommended pattern is "Store content externally and record references on the spans" (`gen_ai.input.messages_ref` and similar), which "enables separate access controls". — [GenAI conventions README](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/README.md)
- MCP tracing: propagate context by injecting `traceparent`, `tracestate`, `baggage` into the request's `params._meta`; the receiver uses it as remote parent. The MCP spec documents the same keys (SEP-414). — [MCP conventions](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/mcp/README.md); [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)

**Tools**

| Tool | Licence and hosting | Notes | Source |
|---|---|---|---|
| Langfuse | Described as "open-source", "self-hostable"; a few features marked EE; self-host needs Postgres, ClickHouse, Redis/Valkey, blob storage; docs labelled v4 | OpenTelemetry-based tracing, sessions, agent graphs, versioned prompts with labels, datasets, experiments, LLM-as-judge, annotation queues, MCP server, AI gateway | [docs](https://langfuse.com/docs), [self-hosting](https://langfuse.com/self-hosting) (undated) |
| Arize Phoenix | Elastic License 2.0; self-hosting is free and permitted; may not be offered to others as a managed service | Built on OpenTelemetry/OpenInference; single container, SQLite or Postgres | [Phoenix licence](https://arize.com/docs/phoenix/self-hosting/license) (search-level) |
| LangSmith | Closed; self-hosting is an Enterprise add-on | Observability, evaluation, prompt hub, datasets; OTLP ingest reported by a third party | [LangSmith self-hosted](https://docs.langchain.com/langsmith/self-hosted) (search-level) |
| Braintrust | Closed platform; SDKs open; enterprise hybrid deployment (data plane in customer cloud) | Evaluation-led; a competitor page says hybrid self-hosting closed to new customers from 2026-11-04 (unverified) | [MLflow comparison](https://mlflow.org/braintrust-alternative) (competitor, search-level) |
| Opik (Comet) | Apache-2.0; core features in the open-source tier | Tracing, test suites, monitoring, evaluation, agent optimizer | [Comet comparison](https://www.comet.com/site/products/opik/compare/braintrust-vs-opik/) (vendor, search-level) |
| MLflow | Apache-2.0, Linux Foundation | Tracing, evaluation, prompt management, gateway with no gated tiers | [MLflow comparison](https://mlflow.org/braintrust-alternative) (vendor, search-level) |
| Helicone | Acquired by Mintlify on Mar 3, 2026; security and bug fixes only, customers to be migrated | Not a safe new dependency | [Helicone blog](https://www.helicone.ai/blog/joining-mintlify), [Mintlify blog](https://mintlify.com/blog/mintlify-acquires-helicone) (search-level) |

- Langfuse was reportedly acquired by ClickHouse in January 2026 with no announced licence change (search-level, secondary). — [dev.to comparison](https://dev.to/shubhampalriwala/best-llm-observability-tools-in-2026-tracing-evals-cost-and-prompts-compared-38d5)
- Cost tracking in Langfuse: cost is either ingested from the provider response (takes priority) or inferred by multiplying submitted usage by a model definition's prices; it "no longer estimates token counts from inputs and outputs". Usage is stored per type (input, output, cached, reasoning, audio); pricing tiers can depend on usage (example: input over 200,000 tokens); definitions resolve project, then organization, then built-in. — [Langfuse token and cost tracking](https://langfuse.com/docs/observability/features/token-and-cost-tracking)
- Prompt management practice: immutable versions with movable labels such as `production`; a small "promotion-gate dataset" seeded from production traces and run on every change; protected labels so only approvers can repoint production; failures fed back as new test cases (search-level). — [Langfuse prompt CI/CD guide](https://langfuse.com/resources/engineering/prompt-cicd); [Braintrust guide](https://www.braintrust.dev/articles/how-to-build-a-prompt-ci-cd-pipeline)
- Anthropic on evaluating its multi-agent system: start with about 20 real queries; one LLM judge call producing a 0.0 to 1.0 score plus pass/fail matched human judgment best; human testing still caught source-selection bias; for state-changing agents judge the end state, not each step. — [Anthropic, multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) (Jun 13, 2025)

### Inferences
- A power-user view (prompts, traces, agent graph, cost, learned items) can be built on the OTel GenAI span model: `invoke_agent` and `execute_tool` spans give the graph; token histograms and per-span usage give cost; `gen_ai.evaluation.result` events attach scores; content references keep message text in a separately access-controlled store.
- Because every GenAI convention is still Development and v0.1.0 renamed core metrics, emit through a thin internal layer and pin the convention version rather than writing attribute names throughout the code.
- Propagating `traceparent` in MCP `_meta` lets a connecting coding agent's trace and the platform's internal agent trace join, if the client sends it.

### Gaps
- OTel stability dates: no primary statement of when any GenAI signal will be marked Stable was found.
- Feature claims for Phoenix, LangSmith, Braintrust, Opik and MLflow come from search summaries, partly of competitor pages; their own current docs were not read. Pricing was not researched.
- "Replay" (re-running a recorded trace against a new prompt) was confirmed only as dataset-from-trace plus experiments in Langfuse's guide; other tools' replay features were not verified.

## 8. Multi-agent orchestration: what 2025 and 2026 write-ups report

### Takeaway
Published experience agrees on a narrow recipe: an orchestrator that delegates read-heavy, parallel work to sub-agents with clean contexts, keeps writes and decisions single-threaded, and adds a separate reviewer; the price is roughly 4x (single agent) to 15x (multi-agent) the tokens of a chat. Teams repeatedly report gains from removing structure as models improve.

### Cited Findings
- Anthropic's research system (Jun 13, 2025): lead agent plans and spawns sub-agents in parallel, plus a citation agent. It beat a single agent by 90.2% on an internal research evaluation. "agents typically use about 4× more tokens than chat interactions, and multi-agent systems use about 15× more tokens than chats." Token usage alone explained 80% of performance variance on BrowseComp. — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- Fit, same source: good for high-value, parallelizable work exceeding one context window; poor where agents need shared context or have many dependencies, including most coding. Early failures: spawning 50 sub-agents for simple queries, endless search for nonexistent sources, duplicated work from vague delegation, preferring SEO-optimized content farms over authoritative sources. Effort rules: 1 agent with 3 to 10 tool calls for simple facts, 2 to 4 sub-agents for comparisons, more than 10 for complex research. — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- Operations, same source: resume from checkpoints rather than restart; full production tracing was needed to debug; rainbow deployments because agents are always mid-run; synchronous sub-agent batches are a bottleneck. — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- Cognition (Jun 12, 2025): "Share context, and share full agent traces, not just individual messages" and "Actions carry implicit decisions, and conflicting decisions carry bad results"; default to a single-threaded agent. — [Cognition, Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents)
- Cognition's follow-up (Apr 22, 2026): what works is read-only sub-agents (which "mostly resemble tool calls"), a writer plus a clean-context reviewer (Devin Review catches about 2 bugs per PR, about 58% severe), a smaller model escalating to a larger "smart friend", and a manager delegating to child agents (which the author says still needed significant context-engineering work). Parallel writer swarms still lack adoption. "multi-agent systems work best today when writes stay single-threaded." — [Cognition, Multi-Agents: What's Actually Working](https://cognition.com/blog/multi-agents-working)
- Anthropic context engineering (Sep 29, 2025): sub-agents may use tens of thousands of tokens but return a condensed summary of about 1,000 to 2,000 tokens; use compaction, structured notes outside the context, and just-in-time retrieval; "do the simplest thing that works". — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Anthropic harness design (Mar 24, 2026): planner, generator, evaluator. Agents grade their own work too positively, and tuning a separate evaluator to be skeptical is "far more tractable" than making a generator self-critical. Costs: solo agent 20 minutes and $9; full harness 6 hours and $200; updated harness 3 hours 50 minutes and $124.70. With newer models, context resets and per-sprint evaluation were removed; the planner was kept. — [Anthropic](https://www.anthropic.com/engineering/harness-design-long-running-apps)
- Cursor (Jan 14, 2026): flat self-coordination with locks failed (twenty agents ran at the effective throughput of two or three) and agents became risk-averse; a planner/worker split worked at hundreds of concurrent agents. "Many of our improvements came from removing complexity rather than adding it." "The harness and models matter, but the prompts matter more." — [Cursor, Scaling long-running autonomous coding](https://cursor.com/blog/scaling-agents)
- MAST taxonomy (v1 Mar 17, 2025; v3 Oct 26, 2025): 14 failure modes in three categories (system design issues, inter-agent misalignment, task verification) from 1,600+ annotated traces across 7 frameworks; "performance gains on popular benchmarks are often minimal". — [arXiv 2503.13657](https://arxiv.org/abs/2503.13657)
- Google-led scaling study (v1 Dec 9, 2025; v3 Apr 8, 2026): 260 configurations; results range "from +80.8% on decomposable financial reasoning" to -70.0% on sequential planning relative to a single agent; architectures without centralized verification propagate errors more; coordination gives diminishing returns once the single-agent baseline is strong. — [arXiv 2512.08296](https://arxiv.org/abs/2512.08296)

### Inferences
- An orchestrator per organization, supervisor per product and sub-agents matches the "manager delegating to children" pattern that Cognition says still needs heavy context engineering; the reported safe subset is sub-agents that research and draft, with one agent (and a person) owning the decision to act.
- Token cost scales with the number of agents that hold large contexts; per-agent cost attribution (section 7) and effort-scaling rules in the orchestrator prompt are the reported controls.
- A separate, clean-context reviewer before any outward text is both the best-evidenced quality pattern and a natural place for the fact and policy checks of section 11.

### Gaps
- No write-up was found giving token-cost multipliers for three-level hierarchies specifically.
- MAST's per-mode frequencies (for example 44.2% system design) appeared only in a search summary and were not checked in the paper.

## 9. Durable execution for long-running agents

### Takeaway
Engines fall into two families: replay of a deterministic workflow from an event history (Temporal) and journaling of steps inside ordinary handlers (Restate, DBOS, Inngest, Cloudflare Workflows, LangGraph checkpoints). All support waiting days for a human without holding compute; they differ in operational weight, licence and how they bound history size.

### Cited Findings
- Temporal: recipes cover durable agents with the Vercel AI SDK, OpenAI Agents SDK and Strands, a durable MCP server, human approval via Signals, and a claim-check pattern to keep large payloads "out of Event History". — [Temporal AI Cookbook](https://docs.temporal.io/ai-cookbook)
- Temporal limits: "Event History is limited to 51,200 Events or 50 MB", with warnings after 10,240 events or 10 MB; 2,000 pending activities, child workflows or signals per execution by default. — [Temporal limits](https://docs.temporal.io/workflow-execution/limits)
- Restate: "a durable execution runtime for building resilient services, workflows, and AI agents"; records each step in a journal and replays completed steps; Virtual Objects give "a single writer per key"; "runs as a single binary and does not require an external database"; server under a BSL licence, SDKs MIT; self-hosted, cloud or BYOC. Performance claims are the vendor's own. — [Restate](https://restate.dev/)
- DBOS: "a library for building reliable programs" for Python, TypeScript, Go, Java and Rust, with queues "backed by Postgres", scheduled workflows and a workflow UI. — [DBOS docs](https://docs.dbos.dev/)
- Inngest: a run paused with `step.waitForEvent` resumes "without keeping your function process running while it waits". — [Inngest docs](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event)
- Cloudflare Agents with Workflows: durable approval gates up to 365 days; agent state in Durable Objects survives hibernation. — [Cloudflare Agents](https://developers.cloudflare.com/agents/concepts/human-in-the-loop/)
- LangGraph: checkpointers persist thread state for human-in-the-loop, time travel and fault tolerance; in-memory savers lose everything on restart; checkpoints grow and need pruning. — [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/durable-execution)
- Secondary comparisons (vendor-adjacent blogs, search-level): Temporal is the most mature but needs a cluster or Temporal Cloud; DBOS is the lightest for teams already on Postgres, with throughput bounded by that database; Inngest suits serverless TypeScript and is SSPL-licensed; Cloudflare Workflows bills no CPU while idle. — [agentpedia comparison](https://agentpedia.codes/blog/temporal-vs-inngest-vs-trigger-dev-vs-restate-agents-2026); [metacto guide](https://www.metacto.com/blogs/durable-execution-ai-agents)

### Inferences
- Long agent loops with many tool calls press against Temporal's history limit, so they need continue-as-new or child workflows; journal-based engines avoid deterministic-replay constraints but still require idempotent side effects around waits (LangGraph states this explicitly).
- The engine also determines the approval mechanism of section 6 (signal, awaited event, interrupt, approval gate), so the two choices should be made together.

### Gaps
- Licences for Temporal, DBOS and Inngest were not confirmed on their own pages. AWS Lambda durable functions, Vercel Workflow, Trigger.dev, Hatchet and Azure Durable Task were not researched.
- Restate's AI documentation page returned 404 at the guessed URL; only the home page was read.

## 10. Self-improving agent systems with evidence

### Takeaway
The evidenced methods improve text, not weights: stored reflections, libraries of reusable skills, and incrementally curated playbooks, with prompt changes accepted only when they win on held-out examples. The main documented risks are loss of detail from repeated rewriting and poisoned or wrong memories, for which the literature recommends provenance, versioning, rollback and separate evaluators.

### Cited Findings
- Reflexion (Mar 2023): agents "maintain their own reflective text in an episodic memory buffer"; 91% pass@1 on HumanEval versus 80% for GPT-4. — [arXiv 2303.11366](https://arxiv.org/abs/2303.11366)
- Voyager (May 2023): "an ever-growing skill library of executable code for storing and retrieving complex behaviors" plus self-verification; 3.3x more unique items and milestones up to 15.3x faster than prior work, in Minecraft. — [arXiv 2305.16291](https://arxiv.org/abs/2305.16291)
- ACE (Oct 6, 2025; ICLR 2026): treats context as an evolving playbook built by generation, reflection and curation; names "brevity bias" and "context collapse" (iterative rewriting erodes detail); reports +10.6% on agent benchmarks and +8.6% on finance, and that it "could adapt effectively without labeled supervision and instead by leveraging natural execution feedback". — [arXiv 2510.04618](https://arxiv.org/abs/2510.04618)
- ACE avoids collapse with incremental itemized additions merged by deterministic logic rather than full rewrites; playbooks grow long (18K+ tokens) (search-level from the paper's HTML). — [arXiv 2510.04618 HTML](https://arxiv.org/html/2510.04618)
- GEPA (Jul 25, 2025; ICLR 2026 oral): reflects in natural language on sampled trajectories, proposes prompt updates, tests them, and keeps a Pareto frontier of candidates; "outperforms GRPO by 6% on average and by up to 20%, while using up to 35x fewer rollouts" and beats MIPROv2 by over 10%. — [arXiv 2507.19457](https://arxiv.org/abs/2507.19457)
- Structured notes as memory: agents write notes or a to-do file outside the context and read them back; a JSON feature list where agents may only flip a `passes` flag resisted accidental overwriting better than Markdown. — [Anthropic context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents); [Anthropic long-running harnesses](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) (Nov 26, 2025)
- Self-grading is unreliable: Anthropic reports that agents rate their own work too positively and that a separate evaluator is easier to make skeptical. — [Anthropic harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps) (Mar 24, 2026)
- Evaluation-gated prompt updates in practice: run the candidate and the production prompt on the same dataset and block promotion if any category gets worse; follow with a small canary slice (search-level, practitioner and vendor guides). — [Langfuse prompt CI/CD guide](https://langfuse.com/resources/engineering/prompt-cicd)
- Memory poisoning: writable cross-session memory "introduces a qualitatively different threat landscape"; a survey proposes "Verifiable Memory Governance" combining "provenance, versioning, and policy-aware retention with retrieval and execution defenses" across write, store, retrieve, execute, share and forget/rollback stages. — [arXiv 2604.16548](https://arxiv.org/abs/2604.16548) (v1 Apr 17, 2026; v7 Dec 5, 2026)
- Reported attack and defense numbers (search-level): MINJA achieves over 95% injection success with query-only access under idealized conditions; one study finds LLM-based detectors miss 66% of poisoned entries; prompt-injection defenses give incomplete coverage for memory poisoning. — [arXiv 2601.05504](https://arxiv.org/html/2601.05504v2); [arXiv 2606.04329](https://arxiv.org/pdf/2606.04329)
- Knowledge-base freshness (search-level, mostly vendor and practitioner sources): similarity ranking ignores age; use content hashes for incremental re-indexing and deletion propagation, store source-modified timestamps and embedding-model versions, apply decay or flag contradictions, treat full rebuilds as migrations, and track stale-retrieval rate. — [Tian Pan](https://tianpan.co/blog/2026-04-20-rag-knowledge-base-freshness-index-rot); [AWS Builder](https://builder.aws.com/content/3GnkedsqHn88mKvSTIGihGr2WFS/rag-retrieves-the-wrong-answer-when-your-corpus-ages-here-is-what-you-can-do)

### Inferences
- "What the system learned" is safest as a list of discrete, attributed items (source run, evidence, date, counters for helped/harmed) that are added and retired one at a time. This matches ACE's delta updates, makes rollback possible, and gives the power-user view something inspectable.
- Lessons derived from untrusted inputs (a reply from an outside party, a scraped page) should not enter shared memory without a check, since the memory-poisoning literature shows that route works; scoping lessons per organization limits spread.
- To avoid learning the wrong lesson from outcome signals, gate promotion of a new prompt or playbook item on a held-out set and on a comparison with the current version, and use a separate evaluator rather than the agent that produced the work.

### Gaps
- No controlled evidence was found for self-improvement on outreach or marketing outcomes specifically; the benchmarks are coding, games, agents and finance tasks.
- No authoritative standard for knowledge-base expiry policies was found; the freshness guidance is practitioner opinion.
- Skills-over-MCP and vendor "skill" libraries were not researched as learning mechanisms.

## 11. Guardrails for outbound text

### Takeaway
Two product classes exist: grounding checks that score a draft against supplied source text, and rule-based verification that checks a draft against formal rules extracted from a policy document. Both have hard limits (language, length, scope), and neither protects against injected instructions, so they complement a human confirmation rather than replace it.

### Cited Findings
- Bedrock contextual grounding check: takes a grounding source, a query and the content to guard; returns a grounding score and a relevance score; "Any new information introduced in the response will be considered un-grounded"; thresholds 0 to 0.99, with 0.7 suggested as a starting point on the Standard tier. — [AWS docs, contextual grounding](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-contextual-grounding-check.html) (undated)
- Limits: 100,000 characters of grounding source, 1,000 for the query, 5,000 for the response; Classic tier supports English, French and Spanish and scores strictly; usable without a model call through the `ApplyGuardrail` API. — [AWS docs, contextual grounding](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-contextual-grounding-check.html)
- Bedrock Automated Reasoning checks: a source document is turned into formal logic rules and variables; the check can "detect factually incorrect statements ... by mathematically proving that generated content contradicts your policy rules" and "highlight unstated assumptions". — [AWS docs, Automated Reasoning checks](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-automated-reasoning-checks.html) (undated)
- Its limits: "operate in *detect mode* only"; no streaming; "English (US) only"; source documents up to 5 MB and 50,000 characters; adds latency; "A `VALID` result guarantees validity only for the parts of the input captured through policy variables"; "No prompt injection protection". — [AWS docs, Automated Reasoning checks](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-automated-reasoning-checks.html)
- AWS's launch post claims "up to 99% verification accuracy" and allows up to two Automated Reasoning policies per guardrail (search-level). — [AWS News Blog](https://aws.amazon.com/blogs/aws/minimize-ai-hallucinations-and-deliver-up-to-99-verification-accuracy-with-automated-reasoning-checks-now-available/)
- Azure AI Content Safety groundedness detection checks a response against provided sources, with a reasoning mode that explains ungrounded segments and a correction feature in preview; English only; one page lists 55,000 characters of sources and 7,500 for text and query (search-level). — [Microsoft Learn](https://learn.microsoft.com/en-us/azure/ai-services/content-safety/concepts/groundedness)
- Temporal publishes a guardrail recipe for content moderation after the model call, with hard-rule overrides. — [Temporal AI Cookbook](https://docs.temporal.io/ai-cookbook)
- Directory rules are also outbound policy constraints: tool responses must contain only data relevant to the request, and side effects must never be hidden or implicit. — [OpenAI plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines)
- On filters as a security control: "95% is very much a failing grade". — [Simon Willison](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)

### Inferences
- A sheet of approved facts fits the grounding-check shape directly: the sheet is the grounding source, the draft is the content to guard, and anything not in the sheet scores as ungrounded. Classic-tier strictness (penalizing reasonable inference) is the behavior wanted for factual claims about a product.
- Rule-style policies (never promise X, always disclose Y) fit rule-based verification or a separate reviewer agent with the policy in its prompt; given the English-only and scope limits, a clean-context reviewer model plus deterministic checks is the more portable design.
- Since these checks only detect, the platform decides what happens next: rewrite and re-check, or route to the person with the flagged claim shown.

### Gaps
- NVIDIA NeMo Guardrails, Guardrails AI, MiniCheck and OpenAI's guardrail tooling were searched for but returned no usable primary result; they are not covered.
- No independent benchmark of grounding-check accuracy on short marketing or outreach text was found.

## 12. Verification: which MCP clients can show a person a confirmation prompt that comes from the server, as distinct from the client's own tool-approval prompt

### Takeaway
**Overall verdict: Confirmed** for several mainstream clients through MCP elicitation, **with a caveat that matters for design**: a server-originated prompt is not proof that a person answered it, because some clients let it be answered by a script or cancel it in unattended runs.

### Cited Findings

| Client | Verdict | Evidence | Source and date |
|---|---|---|---|
| Claude chat (web, desktop, mobile) | Confirmed, only on spec 2026-07-28 | Shows "forms and links from a remote MCP server" in chat "when the call declares `elicitation`"; not in Cowork where separate from chat | [claude.com elicitation](https://claude.com/docs/connectors/building/elicitation), undated, read 2026-12-25 |
| Claude Code | Confirmed (form and URL) | "Claude Code displays an interactive dialog in the terminal"; modes declared per connection; v2.1.287, v2.1.323, v2.1.346 gates | [code.claude.com MCP](https://code.claude.com/docs/en/mcp), undated |
| VS Code GitHub Copilot | Confirmed (form and URL), during an active turn | "Form and URL elicitation are supported during an active turn" | [VS Code guide](https://code.visualstudio.com/api/extension-guides/ai/mcp), 12/15/2026 |
| Cursor / Grok Build | Confirmed as listed; modes not stated | Protocol table: Elicitation "Supported" | [docs.grok.com](https://docs.grok.com/build/agents-window/mcp), undated |
| Microsoft Copilot Cowork | Partly (form only) | "supports form-mode elicitation"; URL mode "Not yet" | [Microsoft Learn](https://learn.microsoft.com/en-us/copilot/cowork/cowork-elicitation-forms), 2026-10-21 |
| Kiro | Confirmed; modes not stated on the page read | "Respond to server elicitation requests" | [kiro.dev](https://kiro.dev/docs/mcp/), Nov 27, 2026 |
| Codex | Partly | Form and URL elicitation in the app-server protocol, gated by an `mcp_elicitations` approval flag (search-level) | [learn.chatgpt.com app server](https://learn.chatgpt.com/docs/app-server), undated |
| ChatGPT | Partly | OpenAI tells server authors to "Use MCP elicitation"; where and in which modes ChatGPT shows it is not stated | [OpenAI, Build an MCP server](https://developers.openai.com/plugins/build/mcp-server), undated |
| Goose | Partly (form; search-level) | Elicitation enabled by default, form mode, 5-minute timeout | [goose docs](https://goose-docs.ai/docs/guides/mcp-elicitation), undated |
| Zed | Refuted | Supports "Tools and Prompts"; elicitation listed as not yet covered | [zed.dev](https://zed.dev/docs/ai/mcp.html), undated |
| Gemini CLI | Could not verify | MCP page does not mention elicitation | [geminicli.com](https://geminicli.com/docs/tools/mcp-server/), undated |
| Devin Desktop (formerly Windsurf) | Could not verify | Page lists transports and OAuth only | [docs.devin.ai](https://docs.devin.ai/desktop/cascade/mcp), undated |

- The distinction is recognized by vendors: "Annotations can be used for up-front confirmation. Elicitations allow for last-minute confirmation." — [Microsoft Learn](https://learn.microsoft.com/en-us/copilot/cowork/cowork-elicitation-forms)
- Caveat 1, scripted answers: in Claude Code, "Hooks can intercept this request and respond programmatically, skipping the dialog entirely"; returning `accept` with `content` means "The server gets your answer and no dialog appears"; for URL mode "a hook that returns `accept` skips the dialog, so the URL never opens." — [Claude Code hooks](https://code.claude.com/docs/en/hooks#elicitation), undated
- Caveat 2, unattended runs: Claude Code cancels in `claude -p` and Agent SDK sessions; VS Code cancels in Autopilot and declines when no turn is active; Claude chat may return `cancel`, `decline` or "No second call". — [Claude Code MCP docs](https://code.claude.com/docs/en/mcp); [VS Code guide](https://code.visualstudio.com/api/extension-guides/ai/mcp); [claude.com elicitation](https://claude.com/docs/connectors/building/elicitation)
- Caveat 3, limits in Claude chat: plan for about 90 seconds to answer, at most nine rounds per tool call, four requests per result, 64 form fields, 4,000-character message shown as plain text; Claude refuses links to Anthropic sites and non-HTTPS links. — [claude.com elicitation](https://claude.com/docs/connectors/building/elicitation)
- A second server-originated mechanism exists only in Claude Code: `_meta["anthropic/requiresUserInteraction"]` forces the client's permission prompt on every call; an `allow` from a permission-prompt tool is converted to a deny, but an Agent SDK `canUseTool` callback can still approve. — [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)

### Inferences
- Form elicitation is suitable for "are you sure, and here is what will be sent" inside attended chat clients, but its `accept` should be treated as the client's answer, not as authenticated human consent.
- URL-mode elicitation is the only variant where a scripted `accept` does not complete the action: the server still waits for the person to act on its own page under a verified session. Combined with an in-app or push approval for clients without URL mode, this covers every client in the table, including those marked "Could not verify".

### Gaps
- Elicitation behavior was not tested hands-on in any client; all verdicts rest on vendor documentation.
- Whether ChatGPT, Codex and Grok Build allow programmatic answers to elicitation, as Claude Code does, was not found.
