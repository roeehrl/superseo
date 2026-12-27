/** Chapter 18a section 12.5. Settled row 21 (Power mode). */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('Knowledge', {
  eyebrow: 'Shared knowledge · checked again on a schedule',
  'title.loading': 'Knowledge',
  'title.summary': {
    one: '{count} tactic, each with its sources and the day it was last checked.',
    other: '{count} tactics, each with its sources and the day it was last checked.',
  },
  sub: 'This is what the Planners draw on. Pin a tactic to make them prefer it. Veto one to keep it out of your plans.',

  // Tabs
  'tabs.label': 'Knowledge views',
  'tabs.tactics': 'Tactics',
  'tabs.ledger': 'Learning ledger',

  // KPI strip
  'kpi.fit': 'Fit your products',
  'kpi.fit_note': 'of {total}',
  'kpi.fit_sub': 'The rest are for product types you do not have.',
  'kpi.evidence': 'How strong the evidence is',
  'kpi.evidence_sub': '{strong} documented or measured · {moderate} vendor or practitioner',
  'kpi.checked': 'Checked in the last 90 days',
  'kpi.checked_sub': {
    one: '{count} overdue until a Researcher reads its sources again.',
    other: '{count} overdue until a Researcher reads its sources again.',
  },
  'kpi.say': 'Your own say',
  'kpi.say_value': '{pinned} pinned · {vetoed} vetoed',
  'kpi.say_sub': 'Yours to change at any time. A veto never leaves your organization.',

  // Filters
  'filter.surface': 'Filter by surface',
  'filter.surface_all': 'All surfaces',
  'filter.type': 'Filter by product type',
  'filter.type_all': 'All types',
  'filter.mine': 'Pinned or vetoed',
  'filter.search': 'Find a tactic',
  'filter.search_placeholder': 'Find a tactic',
  'filter.search_clear': 'Clear search',
  'filter.searched_by_meaning': 'Matched by meaning.',
  'filter.searched_by_words': 'Matched by words (meaning search unavailable right now).',

  // Surfaces
  'surface.search': 'Search',
  'surface.answers': 'AI answers',
  'surface.stores': 'Stores',
  'surface.oss': 'Open source',
  'surface.communities': 'Communities',
  'surface.outreach': 'Email outreach',
  'surface.measure': 'Measure',
  'surface.knowledge': 'Knowledge',

  // Product types
  'type.store_app': 'Store app',
  'type.browser_extension': 'Browser extension',
  'type.desktop_plugin': 'Desktop plugin',
  'type.open_source': 'Open source',
  'type.appliance': 'Appliance',
  'type.business_platform': 'Business platform',

  // Evidence strength
  'evidence.documented': 'Documented',
  'evidence.measured': 'Measured',
  'evidence.vendor_published': 'Vendor published',
  'evidence.practitioner': 'Practitioner',
  'evidence.own_results': 'Own results',

  // Item states
  'state.live': 'Live',
  'state.due': 'Check overdue',
  'state.retired': 'Retired',

  // Table
  'table.title': 'Tactics',
  'table.col_tactic': 'Tactic',
  'table.col_evidence': 'Evidence',
  'table.col_checked': 'Checked',
  'table.col_plans': 'In plans',
  'table.col_say': 'Your say',
  'table.sources_count': { one: '{count} source', other: '{count} sources' },
  'table.overdue': 'overdue',
  'table.none': '—',
  'table.say_pin': 'Pinned',
  'table.say_veto': 'Vetoed',
  'table.show_more': 'Show more tactics',
  'table.showing_of': 'Showing {shown} of {total}',
  'table.footer':
    'Evidence is documented or measured when a primary source or controlled study says it, practitioner when observed, and vendor published when one party reports it.',
  'table.empty': 'No tactics match these filters.',
  'table.empty_search': 'No tactics matched your search.',
  'table.empty_next': 'Try clearing the surface, product type, or search filter.',

  // Changed lately
  'changed.title': 'Changed in the last 30 days',
  'changed.empty': 'No items changed in the last 30 days.',
  'changed.how.added': 'Added',
  'changed.how.changed': 'Changed',
  'changed.how.verified': 'Confirmed',
  'changed.how.retired': 'Retired',

  // Org's own say
  'say.title': 'Your own say',
  'say.empty': 'No tactics pinned or vetoed yet.',
  'say.footer':
    'A veto removes a tactic from new plans. Items already in a plan stay until you take them out.',
  'say.for_org': 'Whole organization',
  'say.for_product': 'For {product}',

  // Detail pane
  'detail.select_hint': 'Select a tactic to inspect its statement, sources, and where it is used.',
  'detail.statement': 'What it is',
  'detail.works_when': 'When it works',
  'detail.fails_when': 'When it fails',
  'detail.mechanism': 'Mechanism',
  'detail.mechanism_check': 'How it is checked',
  'detail.sources': 'Sources',
  'detail.sources_empty': 'No sources listed.',
  'detail.source_opened': 'Read in full',
  'detail.source_snippet': 'Search result only',
  'detail.source_read_on': 'read {day}',
  'detail.used_by': 'Used by',
  'detail.used_by_empty': 'No plan items or lessons currently use this tactic.',
  'detail.used_by_plan_item': 'Plan item',
  'detail.used_by_lesson': 'Lesson',
  'detail.playbook': 'Playbook text',
  'detail.playbook_key': 'Key: {key}',
  'detail.playbook_empty': 'Not tied to a playbook row.',
  'detail.support': 'Results across organizations',
  'detail.support_counts': '{supports} supporting · {contradicts} contradicting',
  'detail.results.several_organizations': 'Supported by results in several organizations',
  'detail.results.early_results': 'Early results',
  'detail.retired': 'Retired',
  'detail.retired_replaced': 'Replaced by {title}',
  'detail.versions': 'History',
  'detail.compare': 'Compare',
  'detail.compare_title': 'Compare versions',
  'detail.compare_left': 'Earlier version',
  'detail.compare_right': 'Later version',
  'detail.compare_close': 'Close',
  'detail.compare_empty': 'At least two versions are needed to compare.',
  'detail.not_found': 'This tactic was not found.',
  'detail.back_to_list': 'Back to knowledge',
  'detail.open_settings': 'Who sets the level',
  'detail.checked_on': 'checked {day}',
  'detail.next_check': 'next {day}',
  'detail.footer':
    'Everything of your own on this page is always shown in full. Recording is the same at every level.',

  // Pin / Veto / Clear
  'act.scope': 'Applies to',
  'act.scope_org': 'Whole organization (Admin)',
  'act.pin': 'Pin',
  'act.pinned': 'Pinned.',
  'act.pin_reason': 'Reason (optional)',
  'act.veto': 'Veto',
  'act.veto_title': 'Veto this tactic',
  'act.veto_reason': 'Why should plans avoid this tactic?',
  'act.veto_submit': 'Veto tactic',
  'act.vetoed': 'Vetoed. No new plan item may rest on it.',
  'act.clear': 'Clear',
  'act.cleared': 'Pin or veto removed.',
  'act.needs_admin': 'Needs an Admin to change organization-wide say.',
  'act.needs_member': 'Needs a Member to pin or veto for a product.',

  // Origin
  'origin.start': 'Seeded',
  'origin.research': 'Researcher',
  'origin.results': 'Results',
  'origin.dated': 'Dated change',
  'origin.admin': 'Platform team',
  'origin.rollback': 'Rollback',
});
