/** Chapter 18a section 7.4, section 14 row 2. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('Onboard3Profile', {
  eyebrow: '{name} · step 3 of 5',
  title: 'This is {name} as the Learner understands it.',
  title_questions: {
    one: 'This is {name} as the Learner understands it. One thing needs your word.',
    other: 'This is {name} as the Learner understands it. {count} things need your word.',
  },
  title_empty: 'No profile has been proposed for {name} yet.',
  save_and_leave: 'Save and leave',
  back: 'Back',
  read_again: 'Read again',
  read_again_ok: 'Started a new learning run.',
  show_work: 'Show work',
  confirm: 'Confirm the profile',
  confirmed_ok: 'Profile confirmed. The Planner has started.',
  all_facts: 'All facts',

  // Ladder
  'steps.label': 'Steps to register a product',
  'steps.done': 'Done',
  'steps.now': 'Now',
  'steps.ahead': 'Ahead',
  'steps.failed': 'Needs attention',
  'step.1.label': '1 · Register',
  'step.1.note': 'Done',
  'step.2.label': '2 · Learn',
  'step.2.note': 'Read by the Learner',
  'step.3.label': '3 · Confirm',
  'step.3.note': 'You confirm the profile',
  'step.4.label': '4 · Plan',
  'step.4.note': 'You accept the first plan',
  'step.5.label': '5 · Connect',
  'step.5.note': 'You connect what it needs',

  // Profile form
  'profile.title': 'The proposed profile',
  'profile.proposed': 'Proposed by the Learner',
  'profile.confirmed': 'Confirmed',
  'profile.one_line': 'What it is, in one line',
  'profile.description': 'What it does',
  'profile.description_hint': 'Written from the sources it read. Edit it freely: your wording wins.',
  'profile.save': 'Save wording',
  'profile.saved': 'Saved a new proposed version.',
  'profile.audiences': 'Who it is for',
  'profile.audiences_empty': 'No audiences proposed yet.',
  'profile.audience_proposed': 'Proposed',
  'profile.audience_confirmed': 'Confirmed',
  'profile.version_note': 'Version {version}',
  'profile.newer_version': 'A newer version arrived. Refresh to review it before confirming.',
  'profile.empty': 'Read the sources first so the Learner can propose a profile.',
  'profile.claims_title': 'Quoted from the sources',
  'profile.already_planned':
    'This product already has a plan. Confirming updates the profile with a new confirmed version.',

  // Questions
  'questions.title': 'Things only you can confirm',
  'questions.count': '{answered} of {total} answered',
  'questions.empty': 'No open questions.',
  'questions.state.open': 'Not answered',
  'questions.state.went_on': 'Went on without answer',
  'questions.state.answered': 'Answered',
  'questions.answer_placeholder': 'Anything to add, in your words',
  'questions.answer_label': 'Your answer',
  'questions.submit': 'Answer',
  'questions.answered_ok': 'Answer saved.',
  'questions.claim_note': 'While this is open, drafts leave out this claim. Nothing else waits on it.',

  // Not read
  'gaps.title': 'What it did not read',
  'gaps.note': 'So you know where the profile is thin',
  'gaps.empty': 'Every linked source was read.',
  'gaps.failed': 'Could not read',
  'gaps.pending': 'Not read yet',

  // Aside: learner run
  'learner.title': 'Read by the Learner',
  'learner.summary': '{pages} items read · {cost}',
  'learner.no_run': 'No learning run recorded yet.',

  // Aside: type
  'type.title': 'Type',
  'type.change': 'Change',
  'type.save': 'Update type',
  'type.saved': 'Product type updated.',
  'type.unset': 'Not set yet',
  'type.store_app': 'Store app',
  'type.browser_extension': 'Browser extension',
  'type.desktop_plugin': 'Desktop or audio plugin',
  'type.open_source': 'Open source or developer tool',
  'type.appliance': 'Security or office appliance',
  'type.business_platform': 'Business platform',
  'type.where': 'Where it lives',

  // Aside: never say
  'never.title': 'Never say',
  'never.empty': 'No never-say entries yet.',
  'never.add_label': 'Add a word or a phrase',
  'never.add_placeholder': 'For example: “the best”',
  'never.reason_label': 'Reason (optional)',
  'never.reason_placeholder': 'Why drafts should avoid this',
  'never.add': 'Add',
  'never.propose': 'Propose',
  'never.added_ok': 'Never-say entry added.',
  'never.proposed_ok': 'Never-say entry proposed.',
  'never.keep': 'Keep this entry',
  'never.keep_one': 'Keep {value}',
  'never.state.proposed': 'Proposed',
  'never.state.confirmed': 'Confirmed',
  'never.state.rejected': 'Rejected',
  'never.footer': 'Checked on every draft. This check cannot be switched off.',
  'never.org_scope': 'All products',

  // Aside: alternatives
  'alts.title': 'Others in the same space',
  'alts.empty': 'No alternatives listed yet.',
  'alts.named_in': { one: '1 thread', other: '{count} threads' },

  // Facts table
  'facts.title': 'Facts found',
  'facts.note': 'Untick one to leave it off the fact sheet',
  'facts.empty': 'No proposed facts waiting to be confirmed.',
  'facts.col.fact': 'Fact',
  'facts.col.source': 'Where it was read',
  'facts.col.keep': 'Keep',
  'facts.col.reject': 'Reject',
  'facts.keep_label': 'Keep fact',
  'facts.keep_one': 'Keep {statement}',
  'facts.reject': 'Reject',
  'facts.reject_one': 'Reject {statement}',
  'facts.reject_reason': 'Not confirmed during onboarding.',
  'facts.rejected_ok': 'Fact rejected.',
  'facts.footer': 'Confirming writes the kept facts to the fact sheet.',

  // Confirm bar
  'confirm_bar.summary':
    'Confirming confirms {facts} facts, {never_say} never-say entries and {audiences} audiences for {name}, in one act.',
  'confirm_bar.note':
    'Open questions do not block confirming. The Planner starts at once from the product type playbook.',
  not_found: 'This product could not be found.',
  back_products: 'Back to Products',
});
