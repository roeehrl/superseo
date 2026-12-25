# 06 — The first customer: the owner's own products

> Internal. This file names products that are not published yet. Remove it or move it out before
> this repository is ever made public.

The platform will be tried first on the owner's own products, most of which are presented on the
Codonic website. This is a snapshot from 2026-12-25, read from the website repository, the
product repositories and the owner's GitHub account. Live store listings and search rankings were not
audited. That belongs to the research.

Status labels are explained in [00-overview.md](00-overview.md).

## 1. Products by type

| Type | Product | What it is |
|---|---|---|
| Store app | Souvenir | Travel expenses in any currency, split with friends, kept as a journal. iOS and Android, free |
| Store app | Pad | Turns an iPad or Android tablet into a pressure-sensitive pen tablet for a Mac or Windows PC. Tablet apps on the App Store and Google Play, host apps as direct downloads, free |
| Store app | Sessa | Private transcription on the user's own iPhone and Mac |
| Store app | MyCNC | Remote Mac and AI-agent command center. Pre-launch |
| Store app | Kav | An open calling app with the user's own AI agent on the line. Early build, not on the website |
| Browser extension | Front Row Audio Enhancer | "Hear every lecture from the front row". A Chrome extension |
| Audio plugins | Alea Scale Shifter, Alea Chord Randomizer | Desktop instruments for improvising musicians, macOS and Windows |
| Open source | hopsesh | Continue a coding-agent session on another machine or in another agent. CLI, TUI and desktop app |
| Open source | LD Manager | A launchd GUI and CLI for macOS |
| Source-available | Oarbank | A self-hosted job queue across the computers a person owns, with an open SDK and a CI module |
| Open source | StreamCore | The streaming engine shared by MyCNC and Pad. Pre-release |
| Open source | Course Core, Course SDK | An adaptive learning runtime and a course authoring SDK |
| Security appliance | NimerPAM | A privileged-access gateway for shared web accounts. Not yet on the website |
| Office appliance | NimerProxy | One box for an office: AI gateway, web proxy and remote desktop. Not yet on the website |
| Business platform | InAction | An AI-native learning platform with learner, HR and admin apps |
| Business platform | Nimerdash | A multi-tenant course platform |
| Business platform | MrFix | A product for architecture studios, with a site of its own |
| Business platform | Kolframe | A voice-first narrated video studio. Private, before proof of concept |

Internal tooling, such as Seatwatch and the finance system, is left out. NimerPay, the billing
service for the owner's products, is not a product to market, but SuperSEO is assumed to bill
through it.

## 2. Public repositories

Stars on 2026-12-25:

| Repository | Stars |
|---|---|
| ldmanager | 38 |
| hopsesh | 17 |
| oarbank | 3 |
| oarbank-sdk | 1 |
| oarbank-module-ci, streamcore, course-core, course-sdk | 0 each |

hopsesh also has a Homebrew tap and a Scoop bucket.

## 3. What already exists for discovery

| Where | What |
|---|---|
| The website, `codonic.dev` | Product pages on two shelves, Apps and Developer tools. 39 guide entries in the local checkout (hopsesh 16, Souvenir 6, Pad 4, LD Manager 4, Oarbank 4, Alea 4, Front Row 1). Two free tools for Souvenir, a travel budget calculator and a trip cost splitter. `llms.txt` and `llms-full.txt`, structured data, a sitemap |
| The `app-seo` skill, in the owner's skills folder | A single-user playbook run inside one product repository. It understands the product, audits its public surfaces, plans and captures assets from a scripted demo environment, prepares the repository, the site page and the store listings, then researches and writes a growth plan with drafts |
| `marketing/organic-launch/` in the website repository | A zero-budget, human-run launch and discovery plan for Pad and Souvenir, with a campaign-link scheme that uses one tag per placement |
| The launch folder in the Pad repository | A brief, a growth plan, a checklist and drafts |

Rules those two playbooks already follow, which SuperSEO's guardrails should keep:

- Nothing public without an explicit yes from the owner.
- Demo data only in every image, video and page.
- A never-mention list, and trademark rules.
- Never invent a testimonial, rating, download count, customer or quote.
- No incentivized ratings or reviews.
- Disclose being the maker in every community post and pitch.
- No mass messaging, no automated community posting, no identical cross-posts.
- No bought, swapped or manufactured links.
- Keep facts consistent across the website, the stores and every directory.

## 4. What seems to be missing  (Assumed)

The pages, the guides and `llms.txt` look to be in good shape. What is missing is the weekly
work: finding the conversations, following through, measuring and adjusting. That is the part
SuperSEO would own.

This is a reading of the repositories, not an audit. The owner has run this by hand, one product
at a time, when there was time for it. SuperSEO is that playbook turned into a product that runs
continuously, tracks follow-through and learns from results.

## 5. Patterns in the owner's other products worth reusing  (Proposed)

| Product | Pattern |
|---|---|
| InAction | Separate apps with roles that count only in their own app, "View as", an MCP connector with a parity test, the agent bar, the AI screen. See [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §3 and §4 |
| NimerProxy | Every admin capability is a registered operation reached only through one dispatcher. Agents and people stage changes, and a person applies them. Secrets are write-only |
| NimerPAM | Brokered browser sessions: a signed-in master profile with a private copy per session, the write-back rule, vault sign-in typed as key presses, hand-off to a person, the input gate, the locked browser, recordings. Also the box on the customer's machine: one outbound relay, signed passes, signed releases that update themselves. See [08-browser-control.md](08-browser-control.md) |
| NimerPay | The console and the MCP connector share one operations registry |
| Kolframe | Every planning decision carries a written rationale that a reviewer can read, dispute and revise. A cost ledger with budgets. One command registry behind the CLI, the MCP server and the web command palette |
