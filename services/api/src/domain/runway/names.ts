/** What a stream is called on a screen and in a notice: "MrFix's email outreach". */
import { isProviderKey, provider } from '@superseo/api-contract/manifest/providers';

const works: Readonly<Record<string, { readonly name: string; readonly joins: ' on ' | null }>> = {
  email_outreach: { name: 'email outreach', joins: null },
  email_answers: { name: 'answers to email replies', joins: null },
  posts: { name: 'posts and replies', joins: ' on ' },
  review_replies: { name: 'replies to store reviews', joins: ' on ' },
  listing_changes: { name: 'listing changes', joins: ' on ' },
  directory_submissions: { name: 'directory submissions', joins: null },
  pull_requests: { name: 'pull requests', joins: null },
  answer_samples: { name: 'AI answer readings', joins: null },
};

export function streamName(work: string, place: string | null): string {
  const known = works[work];
  // A kind of task with no group of its own is a stream by itself: stores.store_event.
  if (known === undefined) {
    const name = (work.split('.')[1] ?? work).replaceAll('_', ' ');
    return place === null ? name : `${name} on ${place}`;
  }
  return known.joins === null || place === null ? known.name : `${known.name}${known.joins}${place}`;
}

export const providerName = (key: string): string => (isProviderKey(key) ? provider(key).name : key);
