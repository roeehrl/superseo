/** Chapter 18a section 8.5. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('Brief', {
  // The title: what is true of it now
  'title.open': '{venue} is yours to write. Here is everything you need.',
  'title.held': '{venue} is yours to write, and it is not time to post yet.',
  'title.done': 'You posted this.',
  'title.not_posted': 'Nobody posted this, and nothing waited for it.',
  'title.skipped': 'This was skipped.',
  'title.cancelled': 'This is no longer planned.',
  'title.discarded': 'This brief was set aside.',
  'title.drafting': 'An agent is preparing this brief.',
  sub: 'There is no draft on this page. You get the facts, the structure and the timing. The words and the posting are yours.',
  due: 'Due {day}',
  due_at: 'Due {day}, {time}',
  discuss: 'Discuss this',

  // Optional
  'optional.tag': 'Optional',
  'optional.title': 'Optional: this post is your own and blocks nothing',
  'optional.about':
    'If nobody posts it, the task ends as not posted and the supervisor plans around it. No agent waits for you.',
  'optional.autopost':
    'An admin may let the platform post here as the person whose account it is. The page of the place says what the account risks.',
  'optional.rules': 'The rules of {venue}',

  // What became of it
  'state.held': 'The task is held',
  'state.held_about': 'Posting is still your own act. You can write and check your text now.',
  'state.gates': {
    one: 'One gate is not met yet.',
    other: '{count} gates are not met yet.',
  },
  'state.done': 'Posted. The agents watch it from here.',
  'state.done_by': 'Recorded by {name}, {at}.',
  'state.placements': 'See it in Placements',
  'state.not_posted': 'The window passed',
  'state.not_posted_about':
    'It blocked nothing, and the supervisor planned around it. A later date shows in the calendar.',
  'state.skipped': 'It was skipped',
  'state.cancelled': 'It was cancelled',
  'state.no_task':
    'No task of the plan is behind this brief, so there are no gates and no day. You can still post it and record where it is.',

  // Gates
  'gates.title': 'Gates before you post',
  'gates.met': '{met} of {all} met',
  'gates.about':
    'The platform reads these by itself. The ones that only a person can see are yours to answer.',
  'gates.checked': 'Checked {at}',
  'gates.never': 'Not checked yet',
  'gates.opens': 'Opens {day}',
  'gates.again': 'Check the gates again',
  'gates.checked_now': 'The gates were checked.',
  'gates.yes': 'It is met',
  'gates.no': 'Not yet',
  'gates.tag': 'The tag of the release',
  'gates.tag_hint': 'Such as v0.9.0. The platform then looks for that release.',
  'gates.tag_save': 'Look for this tag',
  'gates.none': 'Nothing holds this back. You can post it when it suits you.',
  'gates.brief': 'The Drafter also names',

  // The structure
  'structure.title': 'The structure that works there',
  'structure.note': 'Points to cover, not sentences to copy',
  'structure.none': 'The brief names no structure for this one.',
  'structure.form': 'The title',
  'structure.links': {
    one: 'At most 1 link.',
    other: 'At most {count} links.',
  },
  'structure.works': 'What works there',
  'structure.source': 'From the rulebook entry of {venue}, verified {day}',
  'structure.source_new': 'From the rulebook entry of {venue}, which nobody has verified yet',
  'structure.knowledge_heading': 'Source guidance',
  'structure.knowledge_source': 'From {sources}',
  'structure.knowledge_verified': 'Verified {day}',
  'structure.knowledge_link': 'See in Knowledge',

  // Your words
  'words.title': 'Your words',
  'words.note': 'Only you write here. No agent can',
  'words.heading': 'Title',
  'words.body': 'Your text',
  'words.optional': 'optional',
  'words.count': '{words} words, {characters} characters',
  'words.title_count': '{used} of {most} characters',
  'words.kept': 'Nothing here is saved. If you leave the page, it is gone.',
  'words.copy': 'Copy my text',
  'words.check': 'Check my text',
  'words.check_about':
    'Runs the checks that are code, with no model. A check points at a phrase and says why. It never rewrites one.',
  'words.link': 'Link (prefilled)',
  'words.pill.fact_sheet': 'Fact sheet',
  'words.pill.never_say': 'Never say',
  'words.pill.mechanical': 'Mechanical rules',
  'words.pill.rulebook': 'Rulebook',
  'words.empty': 'Write something first',
  'words.passes': 'No check of code found something that has to change.',
  'words.problems': {
    one: 'One thing to look at',
    other: '{count} things to look at',
  },
  'words.older': 'You changed the text after this check.',
  'words.not_run': '{check} could not run: {why}',
  'words.in_check': 'Check {number}, {check}',
  'words.part': 'A model reads no text of yours, so {checks} looked only at what code can see.',

  // Post it yourself
  'post.title': 'Post it yourself',
  'post.note': 'We never type on {venue}',
  'post.none': 'The task names no steps.',
  'post.open': 'Open the submit page',
  'post.address': 'Address of your post',
  'post.address_hint': 'The full address, from https:// on',
  'post.done': 'I posted it',
  'post.done_about': 'This records the placement and starts the watch.',
  'post.missing': 'Give the address first',
  'post.skip': 'Skip this one',
  'post.skip_title': 'Skip this post?',
  'post.skip_about': 'It leaves your queue and blocks nothing. The reason helps the supervisor plan.',
  'post.reason': 'Why',
  'post.reason_missing': 'Say why in a few words',

  // After it
  'after.title': 'What happens after',
  'after.none': 'Nothing is planned after this one.',
  'after.step': 'Step {step}',

  // Facts
  'facts.title': 'Facts you may use',
  'facts.sheet': 'Fact sheet',
  'facts.for': 'Picked for this post',
  'facts.rest': 'Also on the sheet',
  'facts.dated': 'Confirmed {day}',
  'facts.until': 'Good until {day}',
  'facts.changed': 'Its source has changed since',
  'facts.copy': 'Copy this fact',
  'facts.none': 'No confirmed fact is on the sheet that may be said in public.',
  'facts.only':
    'What is not on the sheet stays out: claims of speed, comparisons and counts that nobody confirmed.',

  // When
  'when.title': 'When to post',
  'when.slot': 'Your slot',
  'when.day_at': '{day}, {time}',
  'when.window': 'Window ends',
  'when.held': 'Held in the calendar',
  'when.not_held': 'Not in the calendar',
  'when.alone': 'Nothing else of this product is planned on that day.',
  'when.others': {
    one: '1 other task of this product is on that day.',
    other: '{count} other tasks of this product are on that day.',
  },
  'when.calendar': 'Open the calendar',
  'when.none': 'The brief names no best time.',
  'when.no_day': 'No day is set.',

  // Rules
  'rules.title': 'What not to do',
  'rules.source': 'Source',
  'rules.removed': 'What gets removed',
  'rules.disclose': 'Say that you make it',
  'rules.ai': 'About AI',
  'rules.required': 'The place requires it.',
  'rules.not_required': 'The place does not require it.',
  'rules.none': 'The rulebook has no rule for this place yet.',

  // Why
  'why.title': 'Why there is no draft',
  'why.entry': 'Rulebook entry',
  'why.venue': 'Place',
  'why.route': 'Route',
  'why.tier': 'Text',
  'why.brief': 'For this one',
  'why.by': 'Prepared by',
  'why.verified': 'Last verified {day}',
  'why.work': 'Show work',
  'when.hn_title': 'Measured Show HN odds by UTC hour',
  'when.hn_label':
    'Measured share of Show HN posts reaching 100 points: 0.8% between 06:00 and 09:00 UTC and 2.2% between 15:00 and 18:00 UTC. Other studies disagree; your two free hours come first.',
  'when.hn_series': 'Reached 100 points (%)',
  'when.hn_hour': 'UTC window',
  'when.hn_gap': 'Not reported in that study',
  'when.hn_none_why': 'Only two UTC windows were published in that one-year sample.',
  'when.hn_source': 'One-year Show HN sample (13 §5.11)',
  'when.hn_note':
    'Differences are small and a second study names other best hours. Put your two free hours after posting first.',
});
