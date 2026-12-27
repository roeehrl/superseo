/**
 * What the pieces of the design kit need said. A piece takes its words as props and has none of its own, so the
 * same button, the same gap and the same sorted column read alike on every screen (17 section 6, 18a section 5).
 */
import type { Message } from '../../message.ts';

export const ui = {
  // Buttons that mean the same everywhere. A button of an act says the act, and never "OK"
  'ui.optional': 'Optional',

  // Lists, tables and fields
  'ui.filter_all': 'All',
  'ui.filters_clear': 'Clear the filters',

  // The window that figures are for (18a section 4)
  'window.28d': 'Last 28 days',
  'window.prev': 'The 28 days before',
  'window.6w': 'Six windows',
  'window.12w': 'Last 12 weeks',
  'window.dates': 'Two dates',
  'window.between': '{from} to {to}',

  // A number and a gap. Never 0 and never an estimate (18a section 5)
  'gap.not_connected': 'Not connected',
  'gap.not_reported': 'Not reported',
  'gap.not_in_yet': 'Not in yet',
  'gap.under': 'under {count}',

  // Charts and diagrams: each says what it shows in words, and has a table instead of the drawing

  // The state of a step

  // Moments beside a clock
} as const satisfies Record<string, Message>;
