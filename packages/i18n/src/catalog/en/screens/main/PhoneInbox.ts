/** Chapter 18b section 6.5. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('PhoneInbox', {
  'title.waiting': { one: 'One reply needs you.', other: '{count} replies need you.' },
  'title.none': 'Nothing waits for you.',
  'sub.handled': {
    one: '{count} was handled without you.',
    other: '{count} were handled without you.',
  },
  'sub.none_handled': 'No reply was handled without you yet.',
  'sub.no_answer': {
    one: '{count} needs no answer.',
    other: '{count} need no answer.',
  },
  bell: 'Notifications',

  // Filter
  'filter.label': 'Filter by kind',
  'filter.all': 'All',
  'filter.clear': 'Show all',

  // Groups
  'group.unsorted': 'Needs reading',
  'group.unsorted_note': 'Name its kind',
  'group.interested_note': 'An answer waits for your yes',
  'group.not_now_note': 'A thank-you or later date',
  'group.out_of_office_note': 'Automatic reply',
  'group.unsubscribe_note': 'Applied by itself',
  'group.bounce_note': 'Do not contact, lead kept',
  'group.communities': 'In communities',
  'group.communities_note': 'Seen under your posts',
  'group.other': 'Handled',
  'group.other_note': 'Closed or awaiting reply',

  // Row status
  'chip.answer_ready': 'Answer ready',
  'chip.needs_reading': 'Needs reading',
  'chip.needs_answer': 'Needs answer',
  'chip.answer_waiting': 'Waits for yes',
  'chip.by_itself': 'By itself',
  'chip.handled': 'Handled',
  'chip.closed': 'Closed',
  'chip.awaiting_reply': 'Awaiting reply',
  'row.checks': '{passed} of {of} checks',
  'row.suppressed': 'Do not contact',
  'row.answered_under': 'Under a standing approval',
  'row.held_until': 'Held until {day}',
  'row.unsorted': 'Not sorted yet',
  'row.preview': 'Preview',

  // Quick preview / actions sheet
  'sheet.title': 'Reply',
  'sheet.close': 'Close',
  'sheet.open_full': 'Open full reply',
  'sheet.kind_title': 'Correct the kind',
  'sheet.kind_done': 'Updated to {kind}.',
  'sheet.close_done': 'Marked as needing nothing more.',
  'sheet.close_thread': 'Needs nothing more',
  'sheet.from': 'From {name}',
  'sheet.gone': 'The message text is not kept any more.',
  'sheet.unavailable': 'The message text is not available here.',
  'sheet.no_messages': 'No inbound message yet.',

  // Placement replies
  'community.question': 'Question',
  'community.objection': 'Objection',
  'community.thanks': 'Thanks',
  'community.fault_report': 'Fault report',
  'community.hostile': 'Hostile',
  'community.moderator_note': 'Moderator note',
  'community.unsorted': 'Unsorted reply',
  'community.new': 'New',
  'community.queued': 'Queued',
  'community.dismissed': 'Dismissed',
  'community.expired': 'Expired',
  'community.answered': 'Answered',
  'community.open': 'Open post',
  'community.open_confirm': 'Open {host}',
  'community.open_cancel': 'Cancel',
  'community.none': 'No replies under your posts yet.',
  'community.posted': 'Seen {at}',

  // Mailboxes
  'mailbox.none.title': 'No mailbox connected.',
  'mailbox.none.about': 'Mailboxes are set up on a computer.',
  'mailbox.stopped.title': '{address} needs attention',
  'mailbox.stopped.paused_itself': 'This mailbox paused itself to protect sending.',
  'mailbox.stopped.reconnect': 'This mailbox needs to be reconnected on a computer.',
  'mailbox.stopped.hold': 'Sending from this mailbox is held by the platform.',

  // Empty & states
  'empty.title': 'No replies yet.',
  'empty.about': 'Not connected yet? Mailboxes are set up on a computer.',
  'empty.filtered': 'No replies match this filter.',
});
