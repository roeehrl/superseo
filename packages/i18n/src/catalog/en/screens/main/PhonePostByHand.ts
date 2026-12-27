/** Chapter 18b section 6.4. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('PhonePostByHand', {
  back: 'Back to today',
  eyebrow: 'By hand · optional',
  'eyebrow.minutes': 'By hand · optional · {minutes} min',
  skip: 'Skip',
  'title.default': 'Post by hand',
  'title.done': 'Posted on {venue}.',
  'title.skipped': 'Skipped.',
  'title.not_posted': 'Not posted.',
  'title.cancelled': 'Cancelled.',
  'title.drafting': 'Still being prepared.',
  'meta.fit': 'Fit {fit}',
  'meta.asked': 'Asked {at}',
  'meta.due': 'Due {day}',

  // Opportunity outside text
  'opportunity.title': 'From the thread',

  // Brief / Draft content
  'points.title': 'Points to make, in your own words',
  'points.timing': 'When to post',
  'points.do_not': 'What not to do',
  'points.why': 'Why there is no draft',
  'brief_only.about': 'This place wants your own words only.',
  'brief_only.open': 'Open full brief',
  'draft.start': 'A start. Rewrite it before you post',
  'draft.open': 'Open draft',
  'draft.copy': 'Copy text',

  // Write here first
  'write.title': 'Write here first',
  'write.label': 'Your own words',
  'write.hint': { one: '{count} word', other: '{count} words' },
  'write.check': 'Check',
  'write.save': 'Save version',
  'write.saved': 'Saved. Its checks are running.',
  'write.empty': 'Write your version first.',
  'write.unchanged': 'No change to save.',
  'write.cancel': 'Close',
  'write.check.passed': 'All code checks passed.',
  'write.check.flagged': 'Some checks flagged something.',
  'write.check.not_run': 'Not run',
  'write.check.problem': '{check}: {reason}',
  'write.check.coverage_code': 'A model will read this too once saved.',

  // Rules
  'rules.title': 'The rules of {venue}',
  'rules.self_promotion.welcome': 'Self-promotion is welcome.',
  'rules.self_promotion.case_by_case': 'Self-promotion is judged case by case.',
  'rules.self_promotion.limited': 'Self-promotion is limited.',
  'rules.self_promotion.banned': 'Self-promotion is not allowed.',
  'rules.pace_left': {
    one: '{count} post left in the current window.',
    other: '{count} posts left in the current window.',
  },
  'rules.pace_full': 'The pace limit is used up.',
  'rules.pace_full_until': 'The pace limit is used up until {at}.',
  'rules.disclosure': 'Say that you make the product.',
  'rules.paused': 'This place is paused by your organization.',
  'rules.open_venue': 'Open rules',

  // Link
  'link.title': 'Tagged link for this answer',
  'link.copy': 'Copy link',

  // Gates & state notes
  'state.done': 'This post is recorded.',
  'state.done_placements': 'Open placements',
  'state.skipped': 'You skipped this task.',
  'state.not_posted': 'Nobody posted this. It stopped nothing.',
  'state.cancelled': 'This task was cancelled.',
  'state.gate_unmet': 'A gate is not met yet: {says}',
  'state.no_task': 'There is no open task attached to this draft.',
  'state.optional': 'Optional. Skip it and nothing waits: the plan goes on elsewhere.',

  // Foot actions
  'act.open_thread': 'Open the thread',
  'act.open_thread_disabled_gate': 'Blocked until its gates are met.',
  'act.open_thread_disabled_pace': 'Pace limit used up.',
  'act.open_thread_disabled_paused': 'This place is paused.',
  'act.open_thread_no_url': 'No thread address is recorded for this task.',
  'act.write': 'Write here first',
  'act.url_label': 'Address of your comment',
  'act.url_placeholder': 'https://...',
  'act.posted': 'I posted it',
  'act.posted_need_url': 'Paste the public address of your post.',
  'act.posted_done': 'Recorded. Its live check starts now.',
  'act.over_pace': 'Over pace: {says}',
  'act.tasks_held': {
    one: '{count} other task here now waits.',
    other: '{count} other tasks here now wait.',
  },
  'act.skip.title': 'Skip this post?',
  'act.skip.about': 'The supervisor reads your reason. Nothing else waits on it.',
  'act.skip.reason': 'Why are you skipping it?',
  'act.skip.need_reason': 'Write a short reason.',
  'act.skip.confirm': 'Skip task',
  'act.skip.done': 'Skipped. Nothing waits on it.',
  'act.cancel': 'Cancel',
});
