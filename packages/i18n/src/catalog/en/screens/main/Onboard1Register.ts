/** Chapter 18a section 7.2. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('Onboard1Register', {
  eyebrow: 'New product · step 1 of 5',
  eyebrow_registered: '{name} · step 1 of 5',
  title: 'Paste what exists. The Learner reads it and proposes the rest.',
  sub: 'A site, a repository, a store listing, or a package page.',
  save_and_leave: 'Save and leave',
  finish_later: 'Finish later',
  start_learning: 'Start learning',
  continue_to_learning: 'Continue to learning',

  // Ladder
  'steps.label': 'Steps to register a product',
  'steps.done': 'Done',
  'steps.now': 'Now',
  'steps.ahead': 'Ahead',
  'steps.failed': 'Needs attention',
  'step.1.label': '1 · Register',
  'step.1.note': 'You paste what exists · 2 min',
  'step.2.label': '2 · Learn',
  'step.2.note': 'The Learner reads it · about 6 min',
  'step.3.label': '3 · Confirm',
  'step.3.note': 'You confirm the profile · 5 min',
  'step.4.label': '4 · Plan',
  'step.4.note': 'You accept the first plan · 5 min',
  'step.5.label': '5 · Connect',
  'step.5.note': 'You connect what it needs · 4 min',

  // What exists
  'exists.title': 'What exists',
  'exists.note': 'A site, a repository, a store listing, a package page',
  'field.name': 'Product name',
  'field.name_placeholder': 'For example: hopsesh',
  'field.name_hint': 'Shown across the app and used to build its address.',
  'field.links': 'Paste a link, or several at once',
  'field.links_placeholder': 'https://github.com/owner/repo',
  'field.links_hint': 'Separate multiple links with spaces, commas, or new lines.',
  'links.add': 'Add',
  'links.checking': 'Checking…',
  'links.also_read': 'Also read: App Store, Google Play, Chrome Web Store, npm, PyPI, crates.io',
  'links.empty': 'Paste at least one link above to check how it would be read.',
  'links.reachable': 'Reachable',
  'links.not_found': 'Not found',
  'links.remove': 'Remove',
  'links.remove_one': 'Remove {name}',
  'links.no_reachable': 'A product needs at least one reachable link before learning can start.',
  'links.private_note':
    'A private repository is read through the SuperSEO GitHub App, on the repositories you choose, with read access.',
  'links.choose_repos': 'Choose repositories',

  // After registration (product exists, learning paused or managing sources)
  'registered.title': '{name} is registered.',
  'registered.paused': 'Learning has not started yet. Check the links below, then continue when ready.',
  'registered.source_add': 'Add link',
  'registered.source_added': 'Added {name}.',
  'registered.source_remove': 'Remove source',
  'registered.source_removed': 'Removed {name}.',
  'registered.sources_empty': 'No sources are linked yet.',
  'registered.read_state.pending': 'Pending',
  'registered.read_state.reading': 'Reading',
  'registered.read_state.read': 'Read',
  'registered.read_state.failed': 'Failed',
  'registered.read_state.needs_sign_in': 'Needs sign-in',

  // Routes
  'route.api': 'Official API',
  'route.fetch': 'Fetched, no sign-in',
  'route.github_app': 'Read through the GitHub App',
  'route.browser': 'Browser session',

  // Product type
  'type.title': 'Product type',
  'type.note': 'It decides which playbook the first plan starts from',
  'type.auto': 'Let the Learner propose it',
  'type.auto_about': 'It reads the links first, says why, and you confirm the type in step 3.',
  'type.likely': 'Likely, from your links',
  'type.or_choose': 'Or choose it now',
  'type.store_app.name': 'Store app',
  'type.store_app.about':
    'Found inside the store: by the words of its listing, by its ratings, and by a page that turns a visitor into an install.',
  'type.store_app.counted': 'Counted in page views and installs',
  'type.browser_extension.name': 'Browser extension',
  'type.browser_extension.about':
    'Found in the extension store’s search, and kept there by a first run that works: installs against uninstalls decide its place.',
  'type.browser_extension.counted': 'Counted in installs against uninstalls',
  'type.desktop_plugin.name': 'Desktop or audio plugin',
  'type.desktop_plugin.about':
    'Found through editors, forums and plugin hubs, then won or lost at the operating system’s trust prompt.',
  'type.desktop_plugin.counted': 'Counted in downloads that reach a first run',
  'type.open_source.name': 'Open source or developer tool',
  'type.open_source.about':
    'Found on GitHub, in package managers and on curated lists, and in communities where the maker writes and posts in person.',
  'type.open_source.counted': 'Counted in cloners, installs and stars',
  'type.appliance.name': 'Security or office appliance',
  'type.appliance.about':
    'Bought from a short list of names the buyer already knows: trust material, review sites, partners and direct outreach.',
  'type.appliance.counted': 'Counted in replies, meetings and partners',
  'type.business_platform.name': 'Business platform',
  'type.business_platform.about':
    'Found by buyers who search by use case and ask AI assistants, then through the profession’s own directories and outreach.',
  'type.business_platform.counted': 'Counted in leads, demos and trials',

  // Note for learner
  'note.title': 'Anything the links do not say',
  'note.tag': 'Optional',
  'note.label': 'A note for the Learner',
  'note.placeholder': 'For example: which part of the product to lead with, or who uses it most.',
  'note.hint': 'Taken as your word, and shown back to you in step 3 before anything uses it.',

  // Aside
  'next.title': 'What happens next',
  'next.1.when': 'Now · about 6 min',
  'next.1.title': 'The Learner reads every link',
  'next.1.detail': 'The README, releases, docs, site pages, and package manifests it can reach.',
  'next.2.when': 'Then',
  'next.2.title': 'It proposes a profile',
  'next.2.detail': 'What the product is, who it is for, its type, and each fact with where it was read.',
  'next.3.when': 'You · 5 min',
  'next.3.title': 'You confirm, and answer a few questions',
  'next.3.detail': 'A claim it could not verify goes to you, never into a draft.',
  'next.4.when': 'After',
  'next.4.title': 'The Planner proposes the first plan',
  'next.4.detail': 'Each item with its reason, its gate, and what it asks of you.',

  'limits.title': 'Limits of this run',
  'limits.reads': 'Reads',
  'limits.reads_value': 'The links above, and pages they link to on the same site',
  'limits.writes': 'Writes',
  'limits.writes_value': 'Nothing. It only proposes',
  'limits.never': 'Never',
  'limits.never_value': 'Posts nothing, signs in nowhere, and edits no repository',
  'limits.record': 'Record',
  'limits.access_log': 'Access log',

  'existing.title': 'Already here',
  'existing.open_products': 'Products',
  'existing.empty': 'No products registered yet.',
  'existing.state.registered': 'Registered',
  'existing.state.learning': 'Learning',
  'existing.state.profile_proposed': 'Confirm profile',
  'existing.state.planning': 'Planning',
  'existing.state.plan_proposed': 'Review plan',
  'existing.state.planned': 'Running',
  'existing.state.archived': 'Archived',
  'existing.state.paused': 'Paused',

  // Footer summary
  'summary.ready_auto': {
    one: 'One link will be read, and the type is left to the Learner.',
    other: '{count} links will be read, and the type is left to the Learner.',
  },
  'summary.ready_typed': {
    one: 'One link will be read as {type}.',
    other: '{count} links will be read as {type}.',
  },
  'summary.about': 'About 6 minutes of reading. Nothing is posted, and nothing is written to a repository.',
  'summary.not_sent': {
    one: 'One link was not found and will not be sent.',
    other: '{count} links were not found and will not be sent.',
  },
  'summary.paused': 'Registered as {name}. Learning has not started yet.',
  'summary.settings': 'Open settings',
});
