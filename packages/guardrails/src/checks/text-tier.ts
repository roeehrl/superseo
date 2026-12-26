/** Check 1. Chapter 23 section 3. */
import { checkThresholds, type TextTier, textTier } from '@superseo/api-contract/manifest/guardrails';
import type { CheckInput } from '../input.ts';
import { finding, flag } from '../result.ts';
import { distanceFrom } from '../text/measure.ts';

/**
 * The tier that holds for this text. Draft ok falls back to Assisted draft while the entry is
 * not verified. An
 * organization can only make it stricter, and the switch "Let the platform post here as me" opens it to
 * Draft ok for the account it was set for (23 section 14.2).
 */
export function tierOf(input: Pick<CheckInput, 'venue' | 'override'>): TextTier {
  const { venue, override } = input;
  if (override.autopost) return 'draft_ok';
  const entry = textTier(venue.text_tier);
  const own = venue.verify_state === 'unverified' ? entry.unverified_as : venue.text_tier;
  const set = override.text_tier;
  return set !== null && textTier(set).strictness > textTier(own).strictness ? set : own;
}

export function checkTextTier(input: CheckInput) {
  const { version, venue } = input;
  const tier = tierOf(input);
  const evidence = { tier, verify_state: venue.verify_state, venue_version: venue.version };
  if (
    input.draft.kind === 'brief' ||
    (version.body === null && version.fields === null && version.change_set === null)
  ) {
    return finding('text_tier', [], evidence);
  }
  if (tier === 'brief_only') {
    return finding(
      'text_tier',
      [flag('brief_only_prose', '', 'This place is Brief only: the platform holds no prose for it.')],
      evidence,
    );
  }
  if (tier === 'draft_ok') return finding('text_tier', [], evidence);

  if (version.author !== 'person') {
    return finding(
      'text_tier',
      [
        flag(
          'agent_version',
          '',
          `${venue.name} wants a person's own words. This version was written by an agent: rewrite it.`,
        ),
      ],
      evidence,
    );
  }
  const own = versionText(version);
  // A coding agent's version counts as an agent's.
  const compared = input.earlier
    .filter(({ author }) => author !== 'person')
    .map((one) => ({ version: one.version, ...distanceFrom(one.over ?? own, one.text) }))
    .sort((a, b) => a.distance - b.distance);
  const closest = compared[0];
  const least = checkThresholds.assisted_draft_distance_least;
  const close = closest !== undefined && closest.distance < least;
  return finding(
    'text_tier',
    close
      ? (closest.shared.length > 0 ? closest.shared : ['']).map((words) =>
          flag(
            'too_close_to_suggestion',
            words,
            'This place wants your own words. Your text is still close to the suggestion.',
          ),
        )
      : [],
    {
      ...evidence,
      least_distance: least,
      ...(closest === undefined
        ? {}
        : { distance: Number(closest.distance.toFixed(3)), closest_version: closest.version }),
    },
  );
}

/** The prose of a version, without the title of the draft, which all its versions share. */
export function versionText(version: {
  body: string | null;
  fields: Readonly<Record<string, unknown>> | null;
  change_set: readonly { after: string | null }[] | null;
}): string {
  return [
    version.body ?? '',
    ...Object.values(version.fields ?? {}).filter((value) => typeof value === 'string'),
    ...(version.change_set ?? []).map(({ after }) => after ?? ''),
  ]
    .filter((text) => text !== '')
    .join('\n');
}
