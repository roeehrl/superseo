/** Chapter 18a section 7.7. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('Products', {
  eyebrow: 'Products',
  eyebrow_archived: 'Products · archived',
  title: {
    one: 'One product, with the number that matters most for its type.',
    other: '{count} products, each found in a different way.',
  },
  title_empty: 'No products yet.',
  title_archived: {
    one: 'One archived product.',
    other: '{count} archived products.',
  },
  sub: 'Each product has its own playbook, its own supervisor, and one number that matters most for its type.',
  all_numbers: 'All numbers',
  register: 'Register a product',
  show_archived: 'Show archived',
  show_active: 'Show active',
  empty: 'Register your first product. Paste its links, and the Learner proposes the rest.',
  empty_archived: 'No archived products.',

  // Product types
  'type.store_app': 'Store app',
  'type.browser_extension': 'Browser extension',
  'type.desktop_plugin': 'Desktop or audio plugin',
  'type.open_source': 'Open source',
  'type.appliance': 'Security or office appliance',
  'type.business_platform': 'Business platform',
  'type.unset': 'Type pending',

  // Product states
  'state.registered': 'Registered',
  'state.learning': 'Learning',
  'state.profile_proposed': 'Confirm profile',
  'state.planning': 'Planning',
  'state.plan_proposed': 'Review plan',
  'state.planned': 'Running',
  'state.archived': 'Archived',
  'state.paused': 'Paused',

  // Card
  'card.open': 'Open {name}',
  'card.continue_setup': 'Continue setup',
  'card.plan': 'Plan',
  'card.numbers': 'Numbers',
  'card.ask': 'Ask',
  'card.archive': 'Archive',
  'card.archive_one': 'Archive {name}',
  'card.archived_ok': 'Product archived.',
  'card.restore': 'Restore',
  'card.restore_one': 'Restore {name}',
  'card.restored_ok': 'Product restored, paused.',
  'card.delete': 'Delete',
  'card.delete_one': 'Delete {name}',
  'card.deleted_ok': 'Product deleted. Placements and the do-not-contact list stay.',
  'card.main_number': 'Main number · 28 days',
  'card.not_connected': 'Not connected',
  'card.ai_answers': 'In AI answers',
  'card.search_clicks': 'Search clicks',
  'card.plan_title': 'Plan · {campaigns} campaigns',
  'card.plan_heading': 'Plan',
  'card.plan_counts': '{done} done · {running} running · {disputed} disputed',
  'card.plan_none': 'No plan yet',
  'card.week_heading': 'This week',
  'card.week_title': 'This week · {total} tasks · {faster} need you',
  'card.week_auto': '{count} go out by themselves',
  'card.week_none': 'No open tasks this week.',
  'card.supervisor_last_run': '{what} · {at}',
  'card.supervisor_idle': 'Idle',
  'card.supervisor_working': 'Working',
  'card.supervisor_paused': 'Paused',

  // Register banner
  'register_card.title': 'Register another product',
  'register_card.sub':
    'Paste its links. The Learner reads them and proposes a profile, a type, and a first plan.',
  'register_card.start': 'Start',
  'register_card.steps_label': 'Steps to register a product',
  'register_card.done': 'Done',
  'register_card.now': 'Now',
  'register_card.ahead': 'Ahead',
  'register_card.failed': 'Needs attention',
  'register_card.step.1': 'Register',
  'register_card.step.2': 'Learn',
  'register_card.step.3': 'Confirm',
  'register_card.step.4': 'Plan',
  'register_card.step.5': 'Connect',

  // Summary table
  'table.title': 'All products',
  'table.note': '28 days unless a cell says otherwise',
  'table.col.product': 'Product',
  'table.col.type': 'Type',
  'table.col.state': 'Plan',
  'table.col.needs': 'Needs you',
  'table.col.spent': 'Spent today',
  'table.no_spend': 'No spend recorded',

  // Playbooks reference
  'playbooks.title': 'Six product types, six playbooks',
  'playbooks.note': 'The type decides where a plan starts',
  'playbooks.knowledge': 'Knowledge',
  'playbooks.footer':
    'Playbooks belong to the platform and change one tactic at a time. What your own results taught is always yours in Lessons.',
  'playbooks.lessons': 'Lessons',
  'playbooks.col.type': 'Type',
  'playbooks.col.playbook': 'The playbook, in one line',
  'playbooks.col.counted': 'Counted in',
  'playbooks.col.yours': 'Yours',
  'playbooks.none_yet': 'None yet',
  'playbooks.store_app.line':
    'Listing words and first screenshots tested one change at a time, a page for each use case, ratings asked for after real use, every link tagged.',
  'playbooks.store_app.counted': 'Page views and installs',
  'playbooks.browser_extension.line':
    'A name and summary that match what people type, a first run that reaches one success, an uninstall survey, tagged links to the listing.',
  'playbooks.browser_extension.counted': 'Installs against uninstalls',
  'playbooks.desktop_plugin.line':
    'Signed and notarized builds, one clear download button, editors pitched one at a time in their own format, the plugin hubs, a free edition.',
  'playbooks.desktop_plugin.counted': 'Downloads that reach a first run',
  'playbooks.open_source.line':
    'A findable repository, releases on a rhythm, package managers in order, a launch the maker writes and posts, curated lists by project age.',
  'playbooks.open_source.counted': 'Cloners, installs and stars',
  'playbooks.appliance.line':
    'A public trust page and price, review profiles, five to ten partners recruited by hand, founder outreach in batches of 20 to 50.',
  'playbooks.appliance.counted': 'Replies, meetings and partners',
  'playbooks.business_platform.line':
    'Use-case and alternatives pages, review profiles, the profession’s own directories and events, short sequences, trials with an end date.',
  'playbooks.business_platform.counted': 'Leads, demos and trials',

  // Organizations
  'orgs.title': 'Organizations',
  'orgs.current': 'Current',
  'orgs.role.owner': 'Owner',
  'orgs.role.admin': 'Admin',
  'orgs.role.member': 'Member',
  'orgs.role.viewer': 'Viewer',
  'orgs.name_label': 'Organization name',
  'orgs.name_placeholder': 'For example: Acme',
  'orgs.create': 'Create organization',
  'orgs.created_ok': 'Organization created.',
});
