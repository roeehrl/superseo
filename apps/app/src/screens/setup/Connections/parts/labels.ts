/** Human-readable labels for scopes, capabilities, and dated changes on Connections. */
import type { Provider } from './connection.ts';

const googleScopePrefix = 'https://www.googleapis.com/auth/';

/** Strips verbose Google OAuth URL prefixes so scope tokens never wrap mid-word. */
export function shortScope(scope: string): string {
  return scope.startsWith(googleScopePrefix) ? scope.slice(googleScopePrefix.length) : scope;
}

const scopeKeys: Readonly<Record<string, string>> = {
  openid: 'connections.scope.openid',
  profile: 'connections.scope.profile',
  email: 'connections.scope.email',
  w_member_social: 'connections.scope.w_member_social',
  'webmasters.readonly': 'connections.scope.webmasters.readonly',
  'analytics.readonly': 'connections.scope.analytics.readonly',
  'chromewebstore.readonly': 'connections.scope.chromewebstore.readonly',
  'gmail.readonly': 'connections.scope.gmail.readonly',
  'gmail.send': 'connections.scope.gmail.send',
  'gmail.modify': 'connections.scope.gmail.modify',
  'postmaster.traffic.readonly': 'connections.scope.postmaster.traffic.readonly',
  'youtube.upload': 'connections.scope.youtube.upload',
  'youtube.force-ssl': 'connections.scope.youtube.force-ssl',
  threads_basic: 'connections.scope.threads_basic',
  threads_content_publish: 'connections.scope.threads_content_publish',
  threads_manage_replies: 'connections.scope.threads_manage_replies',
  threads_read_replies: 'connections.scope.threads_read_replies',
  threads_keyword_search: 'connections.scope.threads_keyword_search',
  read: 'connections.scope.read',
  'write:statuses': 'connections.scope.write:statuses',
  androidpublisher: 'connections.scope.androidpublisher',
  playdeveloperreporting: 'connections.scope.playdeveloperreporting',
  'devstorage.read_only': 'connections.scope.devstorage.read_only',
  'metadata:read': 'connections.scope.metadata:read',
  'administration:read': 'connections.scope.administration:read',
  'contents:write': 'connections.scope.contents:write',
  'pull_requests:write': 'connections.scope.pull_requests:write',
  'issues:read': 'connections.scope.issues:read',
  'issues:write': 'connections.scope.issues:write',
  'discussions:read': 'connections.scope.discussions:read',
  'discussions:write': 'connections.scope.discussions:write',
  'workflows:write': 'connections.scope.workflows:write',
  'actions:read': 'connections.scope.actions:read',
};

export function scopeLabel(scope: string, t: (key: string) => string): string {
  const short = shortScope(scope);
  const key = scopeKeys[short];
  return key === undefined ? short : t(key);
}

const capabilityKeys: Readonly<Record<string, string>> = {
  'repositories.read': 'connections.capability.repositories.read',
  'traffic.read': 'connections.capability.traffic.read',
  'issues.read': 'connections.capability.issues.read',
  'issues.post': 'connections.capability.issues.post',
  'pull_requests.read': 'connections.capability.pull_requests.read',
  'pull_requests.write': 'connections.capability.pull_requests.write',
  'discussions.read': 'connections.capability.discussions.read',
  'discussions.post': 'connections.capability.discussions.post',
  'releases.write': 'connections.capability.releases.write',
  'labels.write': 'connections.capability.labels.write',
  'workflows.read': 'connections.capability.workflows.read',
  'public.read': 'connections.capability.public.read',
  'apps.read': 'connections.capability.apps.read',
  'reports.read': 'connections.capability.reports.read',
  'reviews.read': 'connections.capability.reviews.read',
  'reviews.reply': 'connections.capability.reviews.reply',
  'listing.read': 'connections.capability.listing.read',
  'listing.write': 'connections.capability.listing.write',
  'assets.read': 'connections.capability.assets.read',
  'ratings.read': 'connections.capability.ratings.read',
  'experiments.write': 'connections.capability.experiments.write',
  'pages.write': 'connections.capability.pages.write',
  'events.write': 'connections.capability.events.write',
  'nominations.write': 'connections.capability.nominations.write',
  'vitals.read': 'connections.capability.vitals.read',
  'status.read': 'connections.capability.status.read',
  'metrics.read': 'connections.capability.metrics.read',
  'search.read': 'connections.capability.search.read',
  'inspection.read': 'connections.capability.inspection.read',
  'sitemaps.read': 'connections.capability.sitemaps.read',
  'keywords.read': 'connections.capability.keywords.read',
  'properties.read': 'connections.capability.properties.read',
  'mail.read': 'connections.capability.mail.read',
  'mail.send': 'connections.capability.mail.send',
  'mail.labels': 'connections.capability.mail.labels',
  'posts.search': 'connections.capability.posts.search',
  'posts.read': 'connections.capability.posts.read',
  'posts.write': 'connections.capability.posts.write',
  'replies.read': 'connections.capability.replies.read',
  'replies.write': 'connections.capability.replies.write',
  'mentions.read': 'connections.capability.mentions.read',
  'numbers.read': 'connections.capability.numbers.read',
  'spam_rate.read': 'connections.capability.spam_rate.read',
  'urls.submit': 'connections.capability.urls.submit',
  'updates.read': 'connections.capability.updates.read',
  'field.read': 'connections.capability.field.read',
  'lab.read': 'connections.capability.lab.read',
  'npm.read': 'connections.capability.npm.read',
  'pypi.read': 'connections.capability.pypi.read',
  'crates.read': 'connections.capability.crates.read',
  'homebrew.read': 'connections.capability.homebrew.read',
};

export function capabilityLabel(key: string, t: (word: string) => string): string {
  const mapped = capabilityKeys[key];
  if (mapped !== undefined) return t(mapped);
  if (!key.includes('.')) return key;
  const words = key.replaceAll('_', ' ').replaceAll('.', ' ').trim();
  return words === '' ? key : words.charAt(0).toUpperCase() + words.slice(1);
}

const surfaceKeys: Readonly<Record<string, string>> = {
  search: 'connections.dated.surface.search',
  answers: 'connections.dated.surface.answers',
  stores: 'connections.dated.surface.stores',
  oss: 'connections.dated.surface.oss',
  communities: 'connections.dated.surface.communities',
  outreach: 'connections.dated.surface.outreach',
  measure: 'connections.dated.surface.measure',
  knowledge: 'connections.dated.surface.knowledge',
};

export function surfaceLabel(
  surface: string,
  providers: readonly Provider[],
  t: (key: string) => string,
): string {
  const matched = providers.find((entry) => entry.provider === surface);
  if (matched !== undefined) return matched.name;
  const key = surfaceKeys[surface];
  if (key !== undefined) return t(key);
  const words = surface.replaceAll('_', ' ').trim();
  return words === '' ? surface : words.charAt(0).toUpperCase() + words.slice(1);
}

const monthNames = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
] as const;

/** Parses a dated-change `date` or month-year `when` string into a sortable ISO day plus display label. */
export function parseChangeWhen(
  date: string | null,
  when: string,
  formatDate: (iso: string) => string,
  locale: string,
): { readonly sortKey: string; readonly display: string } {
  if (date !== null) return { sortKey: date, display: formatDate(date) };
  const match = /\b([A-Za-z]+)\s+(\d{4})\b/.exec(when);
  if (match !== null) {
    const [, monthWord = '', yearWord = ''] = match;
    const monthIndex = monthNames.indexOf(monthWord.toLowerCase() as (typeof monthNames)[number]);
    const year = Number(yearWord);
    if (monthIndex >= 0 && Number.isInteger(year)) {
      const mm = String(monthIndex + 1).padStart(2, '0');
      const lastDay = String(new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()).padStart(2, '0');
      const display = new Intl.DateTimeFormat(locale, {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(year, monthIndex, 1)));
      // Sort month-only announcements after exact dates in the same month (e.g. "6 Apr 2027" before "Apr 2027").
      return { sortKey: `${year}-${mm}-${lastDay}`, display };
    }
  }
  return { sortKey: '9999-12-31', display: when };
}
