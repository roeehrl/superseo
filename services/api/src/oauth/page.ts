/** The approval page, drawn on the server. It runs no script. Chapter 18b section 4.2, chapter 24 section 5. */
import { type LoginLevel, levelNeeded, loginLevel } from '@superseo/api-contract/manifest/access';
import { nearestPath, type Server } from '@superseo/api-contract/ops';
import type { NeverReason, OperationEntry } from '@superseo/api-contract/registry';
import { isLocal } from './addresses.ts';
import type { Client } from './clients.ts';
import { type Html, html } from './html.ts';
import { chosenAtFirst, lasts } from './levels.ts';
import { css } from './style.ts';
import { words } from './words.ts';

export interface Place {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

export interface Look {
  readonly server: Server;
  readonly apiOrigin: string;
  readonly appOrigin: string;
  readonly theme: 'day' | 'night';
}

export interface Viewer {
  readonly name: string;
  readonly email: string;
}

export interface ApprovalView extends Look {
  readonly viewer: Viewer;
  readonly client: Client;
  readonly request: {
    readonly id: string;
    readonly redirect_uri: string;
    readonly requested_level: LoginLevel | null;
  };
  /** Whole minutes since the client asked. */
  readonly askedAgo: number;
  /** The person's organizations. Empty on the admin server, and for a person who has none. */
  readonly places: readonly Place[];
  readonly place: Place | null;
  readonly levels: readonly LoginLevel[];
  /** Whether the person signed in within the last 10 minutes. */
  readonly fresh: boolean;
  readonly entries: readonly OperationEntry[];
  /** The address of the sign-in that leads back to this request. */
  readonly signInAgain: string;
  /** Why the last answer was not taken. */
  readonly problem: string | null;
}

const shapes = {
  lock: '<rect x="5.5" y="11" width="13" height="9" rx="1.5"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  key: '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 9-9M16 7.5l3 3M13.5 10l2 2"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  terminal: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="m7 10 3 2-3 2M12 15h5"/>',
  alert: '<path d="m12 4 9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
} as const;

const icon = (name: keyof typeof shapes, size = 's14'): Html => ({
  markup: `<svg class="ic ${size}" viewBox="0 0 24 24" aria-hidden="true">${shapes[name]}</svg>`,
});

const logo = html`<svg class="logo" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="11.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 1.75v3.5M13 20.75v3.5M1.75 13h3.5M20.75 13h3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path class="hand" d="M13 13 18.6 7.4" fill="none" stroke-width="2" stroke-linecap="round"/><circle class="mark" cx="18.6" cy="7.4" r="2.8"/><circle cx="13" cy="13" r="1.6" fill="currentColor"/></svg>`;

const firstLetter = (name: string): string => (Array.from(name.trim())[0] ?? '?').toUpperCase();
const initials = (name: string): string => {
  const parts = name.trim().split(/\s+/);
  return `${firstLetter(parts[0] ?? '')}${parts.length > 1 ? firstLetter(parts.at(-1) ?? '') : ''}`;
};

function layout(look: Look, viewer: Viewer | null, narrow: boolean, body: Html): string {
  return html`<!DOCTYPE html>
<html lang="en" data-theme="${look.theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${words.title} · SuperSEO</title>
<style>${{ markup: css }}</style>
</head>
<body>
<header>${logo}<span class="wordmark">Super<b>SEO</b></span>${look.server === 'admin' && html`<span class="tag ink">${words.admin}</span>`}<span class="grow"></span>${
    viewer !== null &&
    html`<span class="small dim">${words.signedInAs}</span><span class="av" aria-hidden="true">${initials(viewer.name)}</span><span class="small strong">${viewer.name}</span>`
  }</header>
<main${narrow && html` class="narrow"`}>${body}</main>
</body>
</html>`.markup;
}

/** A page with one message: the request is gone, or it was never a good one. */
export const messagePage = (
  look: Look,
  message: { title: string; text: string; detail?: string | undefined; back?: Html | undefined },
  viewer: Viewer | null = null,
): string =>
  layout(
    look,
    viewer,
    true,
    html`<section class="card"><div class="card-h"><h2>${message.title}</h2></div><div class="card-b col"><p>${message.text}</p>${
      message.detail !== undefined && html`<p class="small dim">${message.detail}</p>`
    }${message.back}</div></section>`,
  );

export const clientName = (client: Client): string => (client.name === '' ? words.noName : client.name);

/** A person with no organization can approve nothing. The client is still told. */
export const noOrganizationPage = (
  view: Pick<ApprovalView, keyof Look | 'viewer' | 'client' | 'request'>,
): string =>
  messagePage(
    view,
    {
      title: words.noOrganization,
      text: words.noOrganizationMore,
      back: html`<form method="post" action="/oauth/authorize"><input type="hidden" name="request" value="${view.request.id}"><button class="btn" name="decision" value="deny">${words.back(clientName(view.client))}</button></form>`,
    },
    view.viewer,
  );

/** How many operations a login of each level reaches, counted from the registry. */
export const reachOf = (server: Server, entries: readonly OperationEntry[], level: LoginLevel): number =>
  entries.filter((entry) => {
    const needed = levelNeeded(entry, server);
    return needed !== null && loginLevel(needed).rank <= loginLevel(level).rank;
  }).length;

/** What only a person does, in the kinds that the registry of this server has. */
export function neverKinds(entries: readonly OperationEntry[]): NeverReason[] {
  return [...new Set(entries.flatMap((entry) => (entry.agents === 'never' ? [entry.never.reason] : [])))];
}

const hour = 3_600_000;
const lastsWords = (server: Server, level: LoginLevel): Html => {
  const { ms, renews } = lasts(server, level);
  return renews
    ? html`<span class="small dim">${words.daysRenewing(ms / hour / 24)}</span>`
    : html`<span class="tag buff">${words.hours(ms / hour)}</span><span class="small dim">${words.thenAgain}</span>`;
};

export function approvalPage(view: ApprovalView): string {
  const { server, client, request, place, viewer } = view;
  const name = clientName(client);
  const placeName = place?.name ?? words.platform;
  return layout(
    view,
    viewer,
    false,
    html`
<div class="row address">${icon('lock')}<span class="mono small"><span class="strong">${new URL(view.apiOrigin).host}</span><span class="faint">/oauth/authorize</span></span></div>
<div class="hero">
<div class="pair">
<div class="end"><span class="tile agent">${icon('terminal', 's24')}</span><span class="small strong">${name}</span><span class="xs faint">${words.anAgent}</span></div>
<div class="wire"><div class="row"><span class="dash"></span><span class="key">${icon('key')}</span><span class="dash"></span></div><span class="eyebrow">${words.as(viewer.name)}</span></div>
<div class="end"><span class="tile" aria-hidden="true">${firstLetter(placeName)}</span><span class="small strong">${placeName}</span></div>
</div>
<h1>${server === 'main' ? words.heading(placeName) : words.adminHeading}</h1>
<p class="lead">${words.lead(viewer.name, name)}</p>
</div>
${view.problem !== null && html`<div class="note danger" role="alert">${icon('alert')}<span>${view.problem}</span></div>`}
<form method="post" action="/oauth/authorize" class="split">
<input type="hidden" name="request" value="${request.id}">
${place !== null && html`<input type="hidden" name="organization" value="${place.id}">`}
<div class="primary">
${whoAsks(view, name)}
${place !== null && organizations(view, place)}
${levelCard(view)}
${server === 'main' && html`<div class="note">${icon('eye')}<span><b>${words.seeItWork}</b> ${words.seeItWorkMore}</span></div>`}
<div class="col">
<div class="row wrap acts">
<button class="btn" name="decision" value="deny" formnovalidate>${words.deny}</button>
<button class="btn primary-act" name="decision" value="approve"><span class="at-none">${words.approve}</span>${view.levels.map(
      (level) => html`<span class="at at-${level}">${words.approveAt(words.level[level])}</span>`,
    )}${icon('arrow')}</button>
</div>
<p class="small faint center">${words.after(name)}</p>
</div>
</div>
<div class="aside">
${lifeCard(view)}
${neverCard(view)}
<section class="card"><div class="card-h"><h2>${words.holds}</h2></div><div class="card-b col"><p class="small">${
      place === null ? words.holdsAdminToken : words.holdsToken(place.name)
    }</p><p class="small dim">${words.holdsMore}</p></div></section>
</div>
</form>
<div class="row wrap small faint foot"><span>${words.signedInAs} ${viewer.name} · ${viewer.email}</span><span>·</span><a href="${view.signInAgain}">${words.otherAccount}</a><span>·</span><span>${words.notFramed}</span></div>`,
  );
}

function whoAsks(view: ApprovalView, name: string): Html {
  const { client, request } = view;
  const known = client.is_verified;
  return html`<section class="card">
<div class="card-h"><h2>${words.who}</h2><span class="small faint">${words.asked(view.askedAgo)}</span></div>
<div class="card-b"><dl>
<dt>${words.client}</dt><dd><span class="strong">${name}</span> <span class="tag ${known ? 'ok' : 'buff'}">${known ? words.verified : words.notVerified}</span> <span class="small faint">${
    known ? words.nameFromDocument(new URL(client.client_id).host) : words.nameFromClient
  }</span></dd>
<dt>${words.returnsTo}</dt><dd><span class="mono small">${request.redirect_uri}</span> <span class="small faint">${
    isLocal(request.redirect_uri) ? words.thisComputer : words.anotherSite(new URL(request.redirect_uri).host)
  }</span></dd>
<dt>${words.registered}</dt><dd class="small">${known ? words.registeredByDocument(client.client_id) : words.registeredByItself}</dd>
</dl></div>
${!known && html`<div class="card-f wait">${icon('alert')}<span>${words.unverifiedWarning}</span></div>`}
<div class="card-f">${icon('alert')}<span>${words.onlyIfYouStarted}</span></div>
</section>`;
}

/** The chosen one goes with the form. Another one is a link, because its role decides which levels are offered. */
function organizations(view: ApprovalView, place: Place): Html {
  return html`<section class="card">
<div class="card-h"><h2>${words.organization}</h2><span class="small faint">${words.oneEach}</span></div>
<div>${view.places.map((one) => {
    const inside = html`<span class="tile s" aria-hidden="true">${firstLetter(one.name)}</span><span class="body"><span class="strong">${one.name}</span><span class="small dim">${words.yourRole(one.role)}</span></span><span class="tag">${one.id === place.id ? words.boundIn : words.choose}</span>`;
    return one.id === place.id
      ? html`<div class="li mid" aria-current="true"><span class="radio" aria-hidden="true"></span>${inside}</div>`
      : html`<a class="li mid" href="/oauth/authorize?request=${view.request.id}&amp;organization=${one.id}">${inside}</a>`;
  })}</div>
<div class="card-f">${icon('info')}<span>${words.boundForGood}</span></div>
</section>`;
}

function levelCard(view: ApprovalView): Html {
  const { server, levels, request, entries } = view;
  const chosen = chosenAtFirst(levels, request.requested_level);
  return html`<section class="card">
<div class="card-h"><h2 id="how-far">${words.howFar}</h2><span class="small faint">${words.nothingAbove}</span></div>
<div role="radiogroup" aria-labelledby="how-far">${levels.map(
    (level) => html`<label class="li" for="level-${level}">
<input type="radio" name="level" id="level-${level}" value="${level}" required${level === chosen && ' checked'}>
<span class="body"><span class="row wrap"><span class="strong">${words.level[level]}</span>${loginLevel(
      level,
    ).effects.map(
      (effect) => html`<span class="tag ${effect.toLowerCase()}">${effect}</span>`,
    )}${level === request.requested_level && html`<span class="tag">${words.theClientAsked}</span>`}<span class="grow"></span>${lastsWords(server, level)}</span>
<span class="small dim">${words.allows[server][level]}</span>
<span class="small faint">${words.reaches(reachOf(server, entries, level), entries.length)}</span>
${
  level === 'operate' &&
  html`<span class="row top small dim">${icon('check')}<span>${words.asksFirst}</span></span><span class="row top small dim">${icon('check')}<span>${words.needsYourYes} ${words.ownText} <span class="mono">pending_approval</span>.</span></span>`
}${
  level === 'administer' &&
  view.place !== null &&
  html`<span class="small dim">${words.offeredAs(view.place.role)}</span>`
}${level === 'administer' && !view.fresh && html`<span class="row top small dim">${icon('info')}<span>${words.needsFresh}</span></span>`}</span>
</label>`,
  )}</div>
</section>`;
}

function lifeCard({ server, appOrigin, levels }: ApprovalView): Html {
  const renewing = levels.map((level) => lasts(server, level)).find((life) => life.renews);
  const ending = levels.map((level) => lasts(server, level)).find((life) => !life.renews);
  const list = nearestPath(server, server === 'main' ? 'AgentLogins' : 'AdminRecords') ?? '/';
  return html`<section class="card">
<div class="card-h"><h2>${words.howLong}</h2></div>
<div class="card-b">${
    renewing === undefined
      ? ending !== undefined &&
        html`<div class="figure"><b>${words.hours(ending.ms / hour)}</b><span class="small dim">${words.thenAgain}</span></div>`
      : html`<div class="figure"><b>${words.days(renewing.ms / hour / 24)}</b><span class="small dim">${words.whileInUse}</span></div>`
  }<ul class="tl">
<li class="sea"><div class="when">${words.today}</div><div class="small strong">${words.starts}</div><div class="small dim">${words.startsMore}</div></li>
${renewing !== undefined && html`<li><div class="when">${words.whileUsed(renewing.ms / hour / 24)}</div><div class="small strong">${words.renews}</div><div class="small dim">${words.renewsMore}</div></li>`}
${ending !== undefined && html`<li><div class="when">${words.after8(ending.ms / hour)}</div><div class="small strong">${server === 'main' ? words.administerEnds : words.adminEnds}</div><div class="small dim">${words.approveAgain}</div></li>`}
<li class="danger"><div class="when">${words.anyTime}</div><div class="small strong">${words.youEnd}</div><div class="small dim">${words.endAt} <a href="${appOrigin}${list}">${words.agentLogins}</a>. ${words.stopsAtOnce}</div></li>
</ul></div>
</section>`;
}

function neverCard({ server, entries }: ApprovalView): Html {
  const said: Partial<Record<NeverReason, string>> = words.neverBy[server];
  // What a person asks about first stands first: the words have that order, and the registry has its own.
  const order = Object.keys(said);
  const kinds = neverKinds(entries).toSorted((one, other) => order.indexOf(one) - order.indexOf(other));
  return html`<section class="card">
<div class="card-h"><h2>${words.never}</h2><span class="small faint">${words.atAnyLevel}</span></div>
<div class="card-b"><ul class="col small">${kinds.map(
    (kind) => html`<li class="row top">${icon('lock')}<span>${said[kind] ?? kind}</span></li>`,
  )}</ul></div>
</section>`;
}
