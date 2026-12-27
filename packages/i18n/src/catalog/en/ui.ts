/**
 * What the pieces of the design kit need said. A piece takes its words as props and has none of its own, so the
 * same button, the same gap and the same sorted column read alike on every screen (17 section 6, 18a section 5).
 */
import type { Message } from '../../message.ts';

export const ui = {
  // Buttons that mean the same everywhere. A button of an act says the act, and never "OK"
  'ui.close': 'Close',
  'ui.cancel': 'Cancel',
  'ui.save': 'Save',
  'ui.edit': 'Edit',
  'ui.remove': 'Remove',
  'ui.back': 'Back',
  'ui.next': 'Next',
  'ui.open': 'Open',
  'ui.retry': 'Retry',
  'ui.undo': 'Undo',
  'ui.copy': 'Copy',
  'ui.copied': 'Copied',
  'ui.download': 'Download',
  'ui.more': 'More',
  'ui.show_more': 'Show more',
  'ui.show_all': 'Show all',
  'ui.show_less': 'Show less',
  'ui.required': 'Required',
  'ui.optional': 'Optional',
  'ui.yes': 'Yes',
  'ui.no': 'No',
  'ui.on': 'On',
  'ui.off': 'Off',

  // Lists, tables and fields
  'ui.sort_by': 'Sort by',
  'ui.sort_ascending': 'Smallest first',
  'ui.sort_descending': 'Largest first',
  'ui.search': 'Search',
  'ui.search_clear': 'Clear the search',
  'ui.filter_all': 'All',
  'ui.filters': 'Filters',
  'ui.filters_clear': 'Clear the filters',
  'ui.no_match': 'Nothing matches.',
  'ui.none': 'None',
  'ui.loading': 'Loading',
  'ui.selected': { one: '{count} selected', other: '{count} selected' },
  'ui.results': { one: '{count} result', other: '{count} results' },
  'ui.of_total': '{shown} of {total}',
  'ui.next_of_queue': { one: 'Next, {count} left', other: 'Next, {count} left' },
  'ui.queue_end': 'That was the last one.',
  'ui.choose': 'Choose',
  'ui.choose_file': 'Choose a file',
  'ui.choose_date': 'Choose a date',
  'ui.password_show': 'Show what is typed',
  'ui.password_hide': 'Hide what is typed',
  'ui.characters': '{count} of {most} characters',

  // The window that figures are for (18a section 4)
  'window.28d': 'Last 28 days',
  'window.prev': 'The 28 days before',
  'window.6w': 'Six windows',
  'window.dates': 'Two dates',
  'window.between': '{from} to {to}',

  // A number and a gap. Never 0 and never an estimate (18a section 5)
  'ui.number_source': '{source}, to {date}',
  'ui.number_origin': 'Where this number comes from',
  'gap.not_connected': 'Not connected',
  'gap.not_reported': 'Not reported',
  'gap.not_in_yet': 'Not in yet',
  'gap.under': 'under {count}',
  'ui.share_answers': { one: '{count} answer', other: '{count} answers' },
  'ui.share_of': '{part} of {whole}',

  // Charts and diagrams: each says what it shows in words, and has a table instead of the drawing
  'ui.chart_as_table': 'Show as a table',
  'ui.chart_as_drawing': 'Show as a chart',
  'ui.chart_day': 'Day',
  'ui.chart_noted': 'What happened',
  'ui.chart_range': 'Range of the sample',
  'ui.chart_hollow': 'Not final yet',
  'ui.legend': 'Legend',
  'ui.diagram_nearer': 'Nearer',
  'ui.diagram_further': 'Further',
  'ui.diagram_whole': 'Show all of it',
  'ui.diagram_save': 'Save the picture',

  // The state of a step
  'ui.step_done': 'Done',
  'ui.step_now': 'Now',
  'ui.step_next': 'Not yet',

  // Moments beside a clock
  'ui.just_now': 'Just now',
  'ui.ago': '{duration} ago',
  'ui.in': 'in {duration}',
} as const satisfies Record<string, Message>;
