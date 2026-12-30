/** Small text and URL normalization helpers for Onboard3Profile. */

/** Trims stray leading punctuation (commas, semicolons, colons, whitespace) from choice option text. */
export function sanitizeOptionText(raw: string): string {
  return raw.replace(/^[\s,;:]+/, '').trim();
}

/** Strips literal markdown inline code backticks for display-only copy. */
export function stripMarkdownCodeTicks(raw: string): string {
  return raw.replace(/`([^`]+)`/g, '$1');
}

const typeWordMap: Readonly<Record<string, string>> = {
  store_app: 'store app',
  browser_extension: 'browser extension',
  desktop_plugin: 'desktop or audio plugin',
  open_source: 'open source or developer tool',
  appliance: 'security or office appliance',
  business_platform: 'business platform',
};

/** Replaces raw snake_case product type keys and removes duplicate trailing second-type sentences. */
export function humanizeTypeRationale(raw: string): string {
  let text = stripMarkdownCodeTicks(raw).trim();
  for (const [key, label] of Object.entries(typeWordMap)) {
    text = text.replaceAll(new RegExp(`\\b${key}\\b`, 'g'), label);
  }
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const deduped: string[] = [];
  for (const sentence of sentences) {
    if (
      /^The second likeliest type is /i.test(sentence) &&
      deduped.some((prev) => /^The second likeliest type is /i.test(prev))
    ) {
      continue;
    }
    deduped.push(sentence);
  }
  return deduped.join(' ');
}

/** Strips trailing section parentheticals (raw or URL-encoded) from a URL or file path. */
function stripTrailingSectionNote(raw: string): string {
  return raw
    .trim()
    .replace(/%20\([^)]*\)$/i, '')
    .replace(/\s+\([^)]*\)$/, '')
    .trim();
}

/** Shortens a raw source URL/place to readable `host/path` or `owner/repo · path (section)` text. */
export function formatShortSourceRef(raw: string): string {
  const trimmed = raw.trim();
  const blob = /^https?:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/[^/]+\/([^\s(]+)(.*)$/i.exec(trimmed);
  if (blob !== null) {
    const file = (blob[2] ?? '').replace(/%20\([^)]*\)$/i, '');
    const rest = (blob[3] ?? '').trim();
    return rest ? `${file} ${rest}` : file;
  }
  const web = /^https?:\/\/(?:www\.)?([^/\s(]+)(\/[^\s(]*)?(.*)$/i.exec(trimmed);
  if (web !== null) {
    const host = web[1] ?? '';
    const path = (web[2] ?? '').replace(/\/+$/, '');
    const rest = (web[3] ?? '').trim();
    return `${host}${path}${rest ? ` ${rest}` : ''}`;
  }
  return trimmed;
}

/**
 * Normalizes a URL for comparing submitted sources against read URLs/gaps:
 * lowercases scheme and host, drops optional `www.`, strips hash and trailing slashes.
 */
export function normalizeUrlKey(raw: string): string | null {
  const cleaned = raw.trim().replace(/[.,;:)>]+$/, '');
  if (cleaned === '' || /\s/.test(cleaned)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned)
    ? cleaned
    : /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/:?#]|$)/i.test(cleaned)
      ? `https://${cleaned}`
      : null;
  if (withScheme === null) return null;
  try {
    const parsed = new URL(withScheme);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${protocol}//${host}${path}${parsed.search}`;
  } catch {
    return null;
  }
}

const urlInTextPattern =
  /(?:https?:\/\/[^\s<>"',;)]+|(?<![@\w/])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"',;)]*)?)/gi;
const notReadGapPattern = /\b(?:not\s+read(?:\s+yet)?|unread|could\s+not\s+read|pending)\b/i;

/** Returns URL keys found inside a free-text gap or step string. */
export function extractUrlKeys(text: string): string[] {
  const keys: string[] = [];
  for (const match of text.matchAll(urlInTextPattern)) {
    const key = normalizeUrlKey(match[0]);
    if (key !== null) keys.push(key);
  }
  return keys;
}

/** Returns true when a gap string describes something unread/skipped rather than an unstated fact. */
export function isNotReadGapText(gap: string): boolean {
  return notReadGapPattern.test(gap);
}

/** Returns true when a profile gap text only notes an already-read URL as unread. */
export function isGapCoveredByReadUrls(gap: string, readKeys: ReadonlySet<string>): boolean {
  if (readKeys.size === 0) return false;
  const direct = normalizeUrlKey(gap);
  if (direct !== null && readKeys.has(direct)) return true;
  if (!notReadGapPattern.test(gap)) return false;
  const urls = extractUrlKeys(gap);
  return urls.some((key) => readKeys.has(key));
}

export interface ReadItem {
  readonly key: string;
  readonly title: string;
  readonly meta?: string;
  readonly href?: string;
}

export interface NotReadItem {
  readonly source: string;
  readonly why: string;
}

const githubBlobPattern = /^https?:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/[^/]+\/(.+)$/i;

function formatReadPlace(raw: string): { title: string; href?: string; key: string } | null {
  const trimmed = stripTrailingSectionNote(raw);
  if (trimmed === '' || trimmed === 'Done' || trimmed === 'The tool answered') return null;
  const blobMatch = githubBlobPattern.exec(trimmed);
  if (blobMatch !== null) {
    const repo = blobMatch[1] ?? '';
    const filePath = stripTrailingSectionNote(blobMatch[2] ?? '');
    const cleanHref = `https://github.com/${repo}/blob/HEAD/${filePath}`;
    return {
      key: normalizeUrlKey(cleanHref) ?? cleanHref.toLowerCase(),
      title: `${repo} · ${filePath}`,
      href: cleanHref,
    };
  }
  const urlKey = normalizeUrlKey(trimmed);
  if (/^https?:\/\//i.test(trimmed) && urlKey !== null) {
    try {
      const parsed = new URL(trimmed);
      const pathPart = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
      return {
        key: urlKey,
        title: `${parsed.hostname.replace(/^www\./, '')}${pathPart}`,
        href: trimmed,
      };
    } catch {
      return { key: urlKey, title: trimmed, href: trimmed };
    }
  }
  return null;
}

const readStepOps = new Set(['source.read', 'browser.fetch', 'browser.read']);

export function extractReadItems(args: {
  readonly run: {
    readonly steps: readonly {
      readonly state: string;
      readonly operation: string | null;
      readonly summary: unknown;
      readonly steps?: readonly {
        readonly state: string;
        readonly operation: string | null;
        readonly summary: unknown;
      }[];
    }[];
  } | null;
  readonly profile: {
    readonly one_line_from: readonly { readonly source_id: string | null; readonly place: string | null }[];
    readonly description_from: readonly {
      readonly source_id: string | null;
      readonly place: string | null;
    }[];
    readonly claims: readonly {
      readonly source_id: string | null;
      readonly place: string | null;
    }[];
  } | null;
  readonly facts: readonly {
    readonly source: {
      readonly source_id: string | null;
      readonly url: string | null;
      readonly place: string | null;
    };
  }[];
  readonly sources: readonly {
    readonly id: string;
    readonly name: string;
    readonly url: string | null;
    readonly repository: string | null;
    readonly read_state: string;
    readonly read_count: number;
    readonly last_read_at: string | null;
  }[];
}): ReadItem[] {
  const seen = new Set<string>();
  const items: ReadItem[] = [];
  const sourceById = new Map(args.sources.map((s) => [s.id, s]));

  const push = (item: ReadItem) => {
    if (seen.has(item.key)) return;
    seen.add(item.key);
    items.push(item);
  };

  if (args.run !== null) {
    const flatSteps = args.run.steps.flatMap((step) => [step, ...(step.steps ?? [])]);
    for (const step of flatSteps) {
      if (step.state !== 'done' || step.operation === null || !readStepOps.has(step.operation)) continue;
      if (typeof step.summary !== 'string') continue;
      const formatted = formatReadPlace(step.summary);
      if (formatted !== null) push(formatted);
    }
  }

  const addSourcePlace = (sourceId: string | null, place: string | null, directUrl?: string | null) => {
    const urlCandidate = directUrl?.trim() || place?.trim() || null;
    if (urlCandidate !== null) {
      const fromUrl = formatReadPlace(urlCandidate);
      if (fromUrl !== null) {
        push(fromUrl);
        return;
      }
      for (const match of urlCandidate.matchAll(urlInTextPattern)) {
        const fromMatch = formatReadPlace(match[0]);
        if (fromMatch !== null) {
          push(fromMatch);
          return;
        }
      }
    }
    const source = sourceId === null ? undefined : sourceById.get(sourceId);
    if (source === undefined || place === null || place.trim() === '') return;
    const cleanPlace = place.trim();
    if (source.repository !== null && !/\s/.test(cleanPlace) && !cleanPlace.includes('(')) {
      const pathOnly = cleanPlace.replace(/:\d+(?:-\d+)?$/, '');
      const href = `https://github.com/${source.repository}/blob/HEAD/${pathOnly}`;
      push({
        key: normalizeUrlKey(href) ?? `${source.id}:${pathOnly.toLowerCase()}`,
        title: `${source.repository} · ${pathOnly}`,
        href,
      });
      return;
    }
    if (source.url !== null) {
      const formatted = formatReadPlace(source.url);
      if (formatted !== null) push(formatted);
    }
  };

  if (args.profile !== null) {
    for (const entry of args.profile.one_line_from) addSourcePlace(entry.source_id, entry.place);
    for (const entry of args.profile.description_from) addSourcePlace(entry.source_id, entry.place);
    for (const claim of args.profile.claims) addSourcePlace(claim.source_id, claim.place);
  }
  for (const fact of args.facts) {
    addSourcePlace(fact.source.source_id, fact.source.place, fact.source.url);
  }
  // Only add bare source rows if they were read and no more specific page/file from them is already listed.
  for (const source of args.sources) {
    const isRead =
      source.read_state === 'read' ||
      (source.read_count > 0 &&
        source.last_read_at !== null &&
        source.read_state !== 'failed' &&
        source.read_state !== 'needs_sign_in');
    if (!isRead) continue;
    const alreadyCoveredByRepo =
      source.repository !== null && items.some((it) => it.title.startsWith(`${source.repository} · `));
    if (alreadyCoveredByRepo) continue;
    if (source.url !== null) {
      const formatted = formatReadPlace(source.url);
      if (formatted !== null) push(formatted);
    }
  }

  // Drop bare GitHub repo root rows when specific files from that repo are already listed.
  return items.filter((item) => {
    const repoRootMatch = /^github\.com\/([^/]+\/[^/]+)$/i.exec(item.title);
    if (repoRootMatch === null) return true;
    const prefix = `${repoRootMatch[1]} · `.toLowerCase();
    return !items.some((other) => other.title.toLowerCase().startsWith(prefix));
  });
}

/** Extracts validated `{ source, why }` entries from a Learner run result. */
export function extractRunNotRead(result: unknown, readKeys: ReadonlySet<string>): NotReadItem[] {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return [];
  const rawList = (result as { not_read?: unknown }).not_read;
  if (!Array.isArray(rawList)) return [];
  const items: NotReadItem[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const source = (entry as { source?: unknown }).source;
    const why = (entry as { why?: unknown }).why;
    if (typeof source !== 'string' || source.trim() === '') continue;
    if (typeof why !== 'string' || why.trim() === '') continue;
    const urlKey = normalizeUrlKey(source);
    if (urlKey !== null && readKeys.has(urlKey)) continue;
    items.push({ source: source.trim(), why: why.trim() });
  }
  return items;
}

const fileNameInTextPattern = /\b[\w./-]+\.(?:swift|md|json|toml|yml|yaml|ts|tsx|js|go|rs|py)\b/gi;
const echoedGapPattern = /\b(?:exact contents of|not read|skipped|full privacy policy)\b/i;

/** True when an open-fact gap merely repeats filenames already explained inside `not_read`. */
export function isGapCoveredByNotRead(gap: string, notReadItems: readonly NotReadItem[]): boolean {
  if (notReadItems.length === 0 || !echoedGapPattern.test(gap)) return false;
  const haystacks = notReadItems.map((item) => item.source.toLowerCase());
  const matches = [...gap.matchAll(fileNameInTextPattern)].map((m) => m[0].toLowerCase());
  if (matches.length === 0) return false;
  return matches.every((file) => haystacks.some((h) => h.includes(file)));
}

/** Detects overly terse or numeric/abbreviated labels such as "UTM" or "1, 5, 15". */
export function isTerseFactText(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === '') return false;
  if (/^[\d\s,./:%+-]+$/.test(trimmed)) return true;
  if (/^[A-Z0-9_-]{1,8}$/.test(trimmed)) return true;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return trimmed.length <= 16 && words.length <= 2;
}
