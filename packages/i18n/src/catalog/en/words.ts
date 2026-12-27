/**
 * The product's vocabulary: chapter 17 sections 4.1 and 6, mockups/kit/WORLD.md, "Words the product uses".
 * A test holds each family against the list of the manifest that fixes it.
 */
import type { Message } from '../../message.ts';

export const words = {
  // Roles of the main app and of the admin app (02 section 2)
  'role.viewer': 'Viewer',
  'role.member': 'Member',
  'role.admin': 'Admin',
  'role.owner': 'Owner',
  'staff_role.support': 'Support',
  'staff_role.scoped': 'Scoped admin',
  'staff_role.admin': 'Admin',
  'staff_role.owner': 'Owner',

  // Levels of an agent login
  'level.read_only': 'Read only',
  'level.operate': 'Operate',
  'level.administer': 'Administer',

  // The three urgencies (28 section 8.1, 17 section 6)
  'urgency.stop': 'Stop',
  'urgency.needs_you': 'Needs you',
  'urgency.fyi': 'For your information',

  // Text tiers of a place (23 section 3)
  'text_tier.brief_only': 'Brief only',
  'text_tier.assisted_draft': 'Assisted draft',
  'text_tier.draft_ok': 'Draft ok',

  // Routes of a post (13 section 5.4)
  'route.api': 'API',
  'route.browser': 'Browser',
  'route.by_hand': 'By hand',
  'route.pull_request': 'Pull request',
  'route.none': 'None',

  // The checks on a draft, in order (23 section 2)
  'check.text_tier': 'Text tier',
  'check.fact_sheet': 'Fact sheet',
  'check.never_say': 'Never say, and trademark rules',
  'check.mechanical': 'Mechanical rules',
  'check.rulebook': 'Rulebook',
  'check.pacing': 'Pacing',
  'check.near_duplicate': 'Near duplicate',
  'check.reviewer': 'Reviewer',

  // Reply kinds (14 section 8)
  'reply_kind.interested': 'Interested',
  'reply_kind.not_now': 'Not now',
  'reply_kind.unsubscribe': 'Unsubscribe',
  'reply_kind.bounce': 'Bounce',
  'reply_kind.out_of_office': 'Out of office',

  // What a standing approval lets go (28 section 2.2)
  'standing_kind.post_api': 'Posts through the API',
  'standing_kind.reply_api': 'Replies in threads',
  'standing_kind.review_reply': 'Replies to store reviews',
  'standing_kind.email_first': 'First emails and follow-ups',
  'standing_kind.email_answer': 'Answers to email replies',
  'standing_kind.listing_change': 'Changes to a listing',
  'standing_kind.directory_form': 'Listings in directories',
  'standing_kind.browser_post': 'Posts through your browser',

  // How much an agent shows in the page (01 section 11)
  'showing.off': 'Off',
  'showing.result': 'Result',
  'showing.checkpoints': 'Checkpoints',
  'showing.steps': 'Steps',

  // How much of the platform's own material an organization sees (16 section 13)
  'observability.outcomes': 'Outcomes',
  'observability.summaries': 'Summaries',
  'observability.read': 'Read',
  'observability.full': 'Full',

  // The mode of the app
  'mode.simple': 'Simple',
  'mode.power': 'Power',

  // The same words everywhere (17 section 4.1)
  'phrase.runs_alone_until': 'Runs alone until {date}',
  'phrase.first_stop': 'First stop: {date}',
  'phrase.went_out_by_itself': 'Went out by itself',
  'phrase.held_for_you': 'Held for you',
  'phrase.decided_without_you': 'Decided without you',
  'phrase.leave_it_until': 'Leave it until {date}',
  'phrase.posts_as_you': 'Posts as you',
  'phrase.would_move_faster': 'Would move faster with you',
  'phrase.post_by_hand': 'Post by hand (optional)',
} as const satisfies Record<string, Message>;
