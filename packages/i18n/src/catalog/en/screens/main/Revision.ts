/** Chapter 18a section 12.4. Settled row 39. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('Revision', {
  eyebrow: 'Revision · {campaign}',
  'title.loading': 'Proposed revision',
  sub: 'The campaign stays as it is until this revision is answered.',
  sub_default: 'If nobody answers by {at}, it is accepted, and can be undone afterwards.',
  sub_discards:
    'This revision discards the campaign. It always waits for a person and is never accepted by default.',
  sub_decided: 'Decided without you on {at}.',

  // Header links
  open_insight: 'The insight',
  open_campaign: 'The campaign',
  open_profile: 'Product profile',
  show_work: 'Show work',
  propose_alternative: 'Propose alternative',

  // States
  'state.proposed': 'Waits for you',
  'state.in_discussion': 'In discussion',
  'state.accepted': 'Accepted',
  'state.applied': 'Applied',
  'state.rejected': 'Rejected',
  'state.expired': 'Expired',

  // KPI strip
  'kpi.tasks': 'Tasks',
  'kpi.tasks_value': '{removed} out, {added} in',
  'kpi.tasks_moved': {
    one: '{count} moved.',
    other: '{count} moved.',
  },
  'kpi.minutes': 'Your time change',
  'kpi.minutes_value': '{minutes} min',
  'kpi.minutes_note': 'Net minutes added or removed from your queue.',
  'kpi.changes': 'Diff lines',
  'kpi.changes_value': '{total}',
  'kpi.changes_note': '{added} added · {removed} removed · {changed} changed',
  'kpi.window': 'Reading window',
  'kpi.window_none': 'No window linked',
  'kpi.window_value': '{from} to {to}',

  // Reasoning
  'reasoning.title': 'The reasoning',
  'reasoning.empty': 'No detailed reasoning was attached.',
  'reasoning.from_insight': 'Behind this revision',
  'reasoning.read_it': 'Read it',
  'reasoning.origin.platform': 'Proposed by the platform',
  'reasoning.origin.person': 'Proposed by a person',
  'reasoning.origin.coding_agent': 'Proposed via coding agent',

  // Diff
  'diff.title': 'What changes in the campaign',
  'diff.legend_removed': 'taken out',
  'diff.legend_added': 'put in',
  'diff.col_change': 'Change',
  'diff.col_what': 'What',
  'diff.col_from': 'Now',
  'diff.col_to': 'If accepted',
  'diff.col_route': 'Route and tier',
  'diff.col_due': 'Due',
  'diff.col_minutes': 'Yours',
  'diff.part.setting': 'Setting',
  'diff.part.place': 'Place',
  'diff.part.task': 'Task',
  'diff.empty': 'No diff lines recorded.',
  'diff.none': '—',
  'diff.minutes': '{minutes} min',
  'diff.footer':
    'Accepting changes the plan only. Every task that goes out in your name still needs your yes, or a standing approval it fits inside.',
  'diff.added': 'Added',
  'diff.removed': 'Removed',
  'diff.changed': 'Changed',

  // Answer card
  'answer.title': 'Your answer',
  'answer.accept': 'Accept the revision',
  'answer.accept_done': 'Revision accepted.',
  'answer.discard': 'Discard the campaign and accept',
  'answer.discard_done': 'Campaign discarded and revision accepted.',
  'answer.reject': 'Reject',
  'answer.reject_done': 'Revision rejected.',
  'answer.reject_reason': 'Reason for rejecting',
  'answer.reject_placeholder': 'For example: keep the checklist article, studios ask for it',
  'answer.reject_required': 'Enter a reason before rejecting.',
  'answer.discuss': 'Discuss',
  'answer.discuss_done': 'Thread opened for discussion.',
  'answer.open_thread': 'Open the thread',
  'answer.undo_label': 'Undo',
  'answer.if_nobody': 'If nobody answers',
  'answer.if_nobody_auto':
    'Accepted on {at}, and marked as decided without you. Undo is available afterwards.',
  'answer.if_nobody_wait': 'Waits for you. Never accepted by default.',
  'answer.not_applied': 'Could not apply yet',
  'answer.rejected_reason': 'Rejected because',
  'answer.decided_by': 'Decided by',
  'answer.applied_at': 'Applied on {at}',
  'answer.replaced_by': 'Replaced by a newer revision.',
  'answer.undone_note':
    'Undone on {at}. The campaign is as it was before, and the revision waits for a person.',
  'answer.replaces': 'Replaces an earlier open revision.',

  // Expected effect & Risk
  'effect.title': 'The expected effect',
  'effect.tag': 'estimate',
  'effect.empty': 'No expected effect recorded.',
  'risk.title': 'The risk',
  'risk.empty': 'No specific risks recorded.',

  // Checks
  'checks.title': 'Checked before it reached you',
  'checks.passed_count': '{passed} of {total} passed',
  'checks.empty': 'Checks are shown while the revision is open.',
  'checks.check.rulebook': 'Rulebook',
  'checks.check.one_change': 'One change a page',
  'checks.check.budget': 'Budget',
  'checks.check.fact_sheet': 'Fact sheet',
  'checks.passed': 'Passed',
  'checks.failed': 'Missing',
  'checks.confirm_link': 'Confirm',

  // Thread
  'thread.title': 'Said about it so far',
  'thread.empty': 'No messages yet.',
  'thread.open': 'Open the thread',
  'thread.author.person': 'Person',
  'thread.author.agent': 'Agent',
  'thread.author.system': 'System',

  // Queue impact
  'queue.title': 'What changes in your queue',
  'queue.group_added': 'Added',
  'queue.group_removed': 'Removed',
  'queue.group_moved': 'Moved',
  'queue.group_made': 'Made',
  'queue.empty': 'No tasks are added, removed, or moved.',
  'queue.moved_from': 'was {from}',
  'queue.minutes': '{minutes} min',

  // Propose alternative modal (revision.propose)
  'propose.title': 'Propose an alternative revision',
  'propose.about':
    'Propose a different change to the same campaign. Any open revision on the same subject is replaced.',
  'propose.subject': 'Subject',
  'propose.reasoning': 'Reasoning',
  'propose.effect': 'Expected effect',
  'propose.risk': 'Risk (optional)',
  'propose.diff_what': 'Change description',
  'propose.diff_to': 'New value',
  'propose.submit': 'Propose revision',
  'propose.done': 'Alternative revision proposed.',

  // Not found
  not_found: 'This revision was not found.',
  back_to_insights: 'Back to insights',

  // Confidence
  'confidence.fact': 'Fact',
  'confidence.measured': 'Measured',
  'confidence.likely': 'Likely',
  'confidence.possible': 'Possible',
  'confidence.too_few_to_tell': 'Too few to tell',
});
