/** Chapter 18b section 2.5. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('Control', {
  eyebrow: 'Agents · Control',
  title: 'Control',
  sub: 'See how much the platform does alone, and make the rules stricter: what needs a person’s yes for each item, where a run must stop, what agents may spend, and the switches that halt work.',

  // Runs alone & standing approvals
  'runs_alone.title': 'Runs alone',
  'runs_alone.outbound_paused': 'All outbound work is paused. Nothing leaves until a person resumes it.',
  'runs_alone.stop_soon': 'First stop is under 2 days away.',
  'standing.title': 'Standing approvals',
  'standing.open': 'Open standing approvals',
  'standing.none': 'No active standing approvals. Every item waits for a person’s yes.',
  'standing.active': 'Active: {count}',
  'standing.paused': 'Paused: {count}',
  'standing.proposed': 'Proposed: {count}',
  'standing.ending_soon': 'Ending within 3 days: {count}',

  // Switches
  'switches.title': 'Switches',
  'switches.sub':
    'Pausing outbound work holds everything approved and everything that would leave under a standing approval too.',
  'switches.agents': 'All agents',
  'switches.outbound': 'All outbound work',
  'switches.platform': 'Platform switch (read-only)',
  'switches.on': 'Running',
  'switches.paused': 'Paused',
  'switches.agents_pause': 'Pause all agents',
  'switches.agents_resume': 'Resume all agents',
  'switches.outbound_pause': 'Pause all outbound work',
  'switches.outbound_resume': 'Resume all outbound work',
  'switches.product_pause': 'Pause {name}',
  'switches.product_resume': 'Resume {name}',
  'switches.product_pause_label': 'Pause',
  'switches.product_resume_label': 'Resume',
  'switches.done_agents_paused': {
    one: 'All agents paused. 1 run stopped.',
    other: 'All agents paused. {count} runs stopped.',
  },
  'switches.done_agents_resumed': {
    one: 'All agents resumed. 1 run resumed.',
    other: 'All agents resumed. {count} runs resumed.',
  },
  'switches.done_outbound_paused': 'All outbound work paused. Nothing is dropped.',
  'switches.done_outbound_resumed': 'All outbound work resumed. Each send is checked again before leaving.',
  'switches.done_product_paused': 'Product paused.',
  'switches.done_product_resumed': 'Product resumed.',

  // Autonomy table
  'autonomy.title': 'The autonomy table',
  'autonomy.sub':
    'Each row is changed individually. Nothing here can loosen the release rule: nothing leaves in a person’s name unless a person approved that exact item, or gave a standing approval whose scope the item is inside.',
  'autonomy.standing_kinds':
    'Kinds a standing approval can cover: post_api, reply_api, review_reply, email_first, email_answer, listing_change, directory_form, browser_post.',
  'autonomy.col.action': 'Action',
  'autonomy.col.default': 'By default',
  'autonomy.col.setting': 'Current setting',
  'autonomy.col.actions': 'Change',
  'autonomy.floor_badge': 'Floor (cannot loosen)',
  'autonomy.person_note':
    'A person’s yes for the item, or a standing approval the item is inside ({count} active).',
  'autonomy.value.default': 'Default',
  'autonomy.value.wait': 'Wait for a person',
  'autonomy.value.auto': 'Automatic',
  'autonomy.set_wait': 'Make wait',
  'autonomy.set_default': 'Use default',
  'autonomy.set_auto': 'Apply automatically',
  'autonomy.done': 'Updated autonomy rule for {row}.',

  // Breakpoints
  'breakpoints.title': 'Breakpoints',
  'breakpoints.sub':
    'A breakpoint stops an agent’s call and turns it into an approval request. It wins over a standing approval.',
  'breakpoints.on': 'On',
  'breakpoints.off': 'Off',
  'breakpoints.amount': 'Amount (USD)',
  'breakpoints.turn_on': 'Turn on',
  'breakpoints.turn_off': 'Remove',
  'breakpoints.done_on': 'Breakpoint turned on.',
  'breakpoints.done_off': 'Breakpoint removed.',

  // Decided without a person
  'decided.title': 'Decided without a person',
  'decided.wait_label': 'Decide without me after (hours, 0–168)',
  'decided.wait_submit': 'Set wait time',
  'decided.wait_done': 'Wait time updated to {hours} hours.',
  'decided.at_zero': 'With wait set to 0, decisions that can be undone are taken at once.',
  'decided.waiting_empty': 'No decisions are waiting for a timer right now.',
  'decided.answer_by': 'Decided on {at}',
  'decided.always_waits':
    'What always keeps waiting: an approval request for one item, a standing approval that ends, a mailbox that paused itself, a lesson that rests on text from outside, a paid collection above the budget, and discarding a campaign. No fact is ever confirmed by default.',

  // Last stops
  'stops.title': 'The last stops',
  'stops.empty': 'No runs were stopped by a breakpoint or a budget recently.',
  'stops.open_run': 'Open run',

  // Directives
  'directives.title': 'Directives',
  'directives.sub': 'Guide a product’s supervisor at its next turn.',
  'directives.product': 'Product',
  'directives.kind': 'Kind',
  'directives.kind.budget_share': 'Budget share (%)',
  'directives.kind.focus': 'Focus',
  'directives.kind.hold': 'Hold',
  'directives.kind.ask': 'Question',
  'directives.share': 'Share (%)',
  'directives.text': 'Directive text',
  'directives.submit': 'Set directive',
  'directives.done': 'Directive saved for the supervisor.',
  'directives.empty': 'No active directives for this product.',
  'directives.close': 'Close',

  // Budgets
  'budgets.title': 'Budgets',
  'budgets.sub': 'At 80% a row carries a notice. At 100% the runs it covers stop.',
  'budgets.empty': 'No budgets configured yet.',
  'budgets.warn': 'Over 80%',
  'budgets.spent': 'Budget spent',
  'budgets.usage': '{spent} of {amount} ({percent}%)',
  'budgets.subject': 'Subject',
  'budgets.period': 'Period',
  'budgets.amount': 'New budget (USD)',
  'budgets.submit': 'Set budget',
  'budgets.done': 'Budget updated.',
  'budgets.subject.org': 'Organization',
  'budgets.subject.product': 'Product',
  'budgets.subject.campaign': 'Campaign',
  'budgets.subject.agent': 'Agent',
  'budgets.subject.connection': 'Connection',
  'budgets.period.day': 'Day',
  'budgets.period.month': 'Month',

  // Cost ledger
  'ledger.title': 'Cost ledger',
  'ledger.sub': 'Split by provider and tier at every level.',
  'ledger.group_by': 'Group by',
  'ledger.group.agent_type': 'Agent type',
  'ledger.group.product': 'Product',
  'ledger.group.run': 'Run',
  'ledger.export': 'Export ledger (CSV)',
  'ledger.export_done': 'Export queued. View it on Data.',
  'ledger.open_data': 'Open Data',
  'ledger.total': 'Total: {cost} ({calls} calls)',
  'ledger.today': 'Today: {cost} ({calls} calls)',
  'ledger.by_provider': 'By provider',
  'ledger.by_tier': 'By tier',
  'ledger.empty': 'No model calls in this range.',
  'ledger.tier_none': 'Default tier',
  'ledger.col.name': 'Group',
  'ledger.col.provider': 'Provider',
  'ledger.col.tier': 'Tier',
  'ledger.col.calls': 'Calls',
  'ledger.col.cost': 'Cost',

  // Queues and quotas
  'quotas.title': 'Queues and provider quotas',
  'quotas.queue.runs': 'Runs: {running} running, {queued} queued of {places} places',
  'quotas.queue.waits': 'Waits: {person} for a person, {timer} for a timer',
  'quotas.queue.browser': 'Browser sessions: {held} held, {queued} queued',
  'quotas.queue.mail': 'Outbound mail: {queued} queued, {sent} of {cap} sent today',
  'quotas.queue.releases': 'Releases queued: {queued}',
  'quotas.queue.collectors': 'Collectors: {queued} queued, {today} today, {failed} failed',
  'quotas.queue.samples': 'Answer samples open: {open}',
  'quotas.not_reported': 'Not reported',
  'quotas.empty': 'No provider quotas reported.',

  // How much agents show
  'showing.title': 'How much agents show in the page',
  'showing.sub': 'Applies at once for you in this app.',
  'showing.off': 'Off',
  'showing.result': 'Result only',
  'showing.checkpoints': 'Checkpoints',
  'showing.steps': 'Every step',
  'showing.done': 'Showing level updated.',
});
