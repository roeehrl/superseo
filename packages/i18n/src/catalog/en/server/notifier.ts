/**
 * The English texts of the notifier: chapter 28 section 8.3 and chapter 18b sections 3.7 to 3.9. The keys of
 * a notice are those of `wording` in the manifest of the notices.
 *
 * `product`, `place` and the other names are what people of the organization typed. Dates are in the reader's
 * own time zone. Nothing here holds a text from outside.
 */
import { type AnyLocale, type Locale, localeEntry, pseudoLocale, sourceLocale } from '../../../locales.ts';
import { pseudoIcuText } from '../../../pseudo.ts';
import { words } from '../words.ts';

const paused = 'Nothing is resumed by default: it stays stopped until a person acts.';
const decided =
  '{decided, select, yes {It is decided without you on {ends_at, datetime}, and can be undone on its page afterwards.} other {It keeps waiting. It is not decided without a person.}}';
const kindOfRecord =
  '{record, select, plan_item {A plan item} campaign {A campaign} audience {An audience} revision {A revision} org_lesson {A lesson} prompt_set {A version of a prompt set} product_profile {An open question} other {A decision}}';
const askedFor =
  '{reason, select, sign_in {a person to sign in} sms_code {a code sent by SMS} captcha {a person to solve its check} device_approval {an approval on your device} passkey {a passkey} code_without_source {a code the platform was given no source for} code_refused {a new code, since it refused two} outside_payload {something that is not in the approved item} other {a person}}';

export const notifierEn = {
  // stop
  'notice.standing.paused.subject': 'Stopped: {name} paused itself, {since, datetime}',
  'notice.standing.paused.line': '{name} has stopped.',
  'notice.standing.paused.why':
    '{trip, select, removed {A post that it released was removed by the place or its moderators.} account_warning {The account got a warning, a restriction or a new challenge at sign-in.} complaint {A reply to something it released was a complaint or hostile.} mail_health {The mailbox it sends from paused itself.} sent_back {Three items in a row failed a check or were refused by the second reader.} fact_changed {A fact that its drafts rest on was withdrawn or changed.} rule_changed {The rules of its place were tightened, and a person has to read the change.} budget {Its budget is spent.} other {The person who gave it may no longer approve.}} So the standing approval paused itself. Nothing more goes out there by itself until a person resumes it.',
  'notice.standing.paused.if_nobody_acts': paused,
  'notice.standing.paused.action':
    'Read what happened, then resume it or end it. Only a person can resume a standing approval that paused itself.',

  'notice.mailbox.paused_itself.subject': 'Stopped: the mailbox {address} paused itself, {since, datetime}',
  'notice.mailbox.paused_itself.line': 'The mailbox {address} has stopped sending.',
  'notice.mailbox.paused_itself.why':
    'It passed a level that stops it: {cause}. No email leaves from it until its owner or an owner of the organization resumes it. Replies are still read.',
  'notice.mailbox.paused_itself.if_nobody_acts': `${paused} People in its sequences keep their place.`,
  'notice.mailbox.paused_itself.action': 'Look at the messages behind it, then resume the mailbox.',

  'notice.mailbox.health_warned.subject': 'Warning: check the mailbox {address}',
  'notice.mailbox.health_warned.line': 'The mailbox {address} crossed a level 1 sending warning.',
  'notice.mailbox.health_warned.why': 'Warning detail: {cause}.',
  'notice.mailbox.health_warned.if_nobody_acts':
    'Sending continues, but further warnings can pause the mailbox automatically.',
  'notice.mailbox.health_warned.action': 'Review the mailbox health on Mailboxes.',

  'notice.linkedin.comments_check.subject': 'Check comments on LinkedIn: {title}',
  'notice.linkedin.comments_check.line':
    'Your LinkedIn post {title} went up recently. Check comments and paste a comment URL to get a draft reply.',
  'notice.linkedin.comments_check.why': 'LinkedIn comments are not fetched automatically.',
  'notice.linkedin.comments_check.if_nobody_acts': 'Nothing stops.',
  'notice.linkedin.comments_check.action': 'Open the post or add a comment opportunity.',

  'notice.sequence.paused_itself.subject': 'Stopped: the sequence “{name}” paused itself, {since, datetime}',
  'notice.sequence.paused_itself.line': 'The sequence “{name}” for {product} has stopped.',
  'notice.sequence.paused_itself.why':
    'A guard stopped it: {cause}. Nobody in it gets another email until a person resumes it. They keep their place.',
  'notice.sequence.paused_itself.if_nobody_acts': paused,
  'notice.sequence.paused_itself.action': 'Look at the messages behind it, then resume or stop the sequence.',

  'notice.handoff.opened.subject':
    'A person is needed: {place} asks for {reason, select, sign_in {a sign-in} sms_code {a code} captcha {a check} device_approval {an approval on your device} passkey {a passkey} other {something}}',
  'notice.handoff.opened.line': `A browser session waits for you: {place} asks for ${askedFor}.`,
  'notice.handoff.opened.why':
    'The platform cannot go on with this alone. It is try {try, plural, other {#}} of 3, and the session closes on {ends_at, datetime}.',
  'notice.handoff.opened.if_nobody_acts':
    'The session closes at {ends_at, time}, and its task is tried again later, at most 3 times. No work is lost.',
  'notice.handoff.opened.action': 'Open the session, take over, do what the site asks, and hand it back.',

  'notice.handoff.lapsed.subject': 'Stopped: “{name}” needs a person at {place}',
  'notice.handoff.lapsed.line': '“{name}” for {product} was tried 3 times and waits for a person.',
  'notice.handoff.lapsed.why':
    'Each time the site asked for a person, and nobody took the session in its 60 minutes. The platform does not try again by itself.',
  'notice.handoff.lapsed.if_nobody_acts': 'The task keeps waiting. Nothing of it goes out.',
  'notice.handoff.lapsed.action':
    'Start it when you have a few minutes, and take the session over when it asks.',

  'notice.connection.lost.subject': 'Stopped: the connection to {name} was lost, {since, datetime}',
  'notice.connection.lost.line': 'The connection to {name} was lost.',
  'notice.connection.lost.why':
    '{provider} no longer accepts the access that was given. What needs this connection waits.',
  'notice.connection.lost.if_nobody_acts': 'It stays lost. Work that needs it waits and is not dropped.',
  'notice.connection.lost.action': 'Connect it again. Only a person can do this, at the provider’s own page.',

  'notice.mailbox.access_lost.subject':
    'Stopped: access to the mailbox {address} was lost, {since, datetime}',
  'notice.mailbox.access_lost.line': 'The platform can no longer reach the mailbox {address}.',
  'notice.mailbox.access_lost.why':
    'The access that was given is no longer accepted. No email leaves from it, and no reply is read.',
  'notice.mailbox.access_lost.if_nobody_acts': 'It stays without access. Replies to it are not seen here.',
  'notice.mailbox.access_lost.action': 'Connect the mailbox again. Only a person can do this.',

  'notice.pause.started.subject': 'Stopped: all outbound work of {organization}, {since, datetime}',
  'notice.pause.started.line': 'All outbound work of {organization} is paused.',
  'notice.pause.started.why':
    '{by, select, none {The platform’s operator paused it.} other {{by} paused it.}} No email, post or browser write leaves, those under a standing approval included. Reading, measuring and drafting go on.',
  'notice.pause.started.if_nobody_acts': paused,
  'notice.pause.started.action': 'See why it was paused, and end the pause when the work may go on.',

  'notice.runway.low.subject': 'Stops {ends_at, date}: {name} for {product}',
  'notice.runway.low.line': '{name} for {product} stops on {ends_at, date}.',
  'notice.runway.low.why':
    '{cause, select, standing_approval_ends {The standing approval it runs under ends then.} approvals_run_out {What is planned after that day has no approval yet.} budget_runs_out {Its budget is spent by then.} sign_in_lapses {A connection or a sign-in that it needs lapses then.} decision_waits {A decision that it depends on still waits.} other {It needs a person to go on after that day.}}',
  'notice.runway.low.if_nobody_acts': 'It stops on {ends_at, date}. Everything else goes on.',
  'notice.runway.low.action': 'Open Today: it says what moves this date.',

  'notice.webhook.paused_itself.subject': 'Stopped: the webhook to {place} paused itself, {since, datetime}',
  'notice.webhook.paused_itself.line': 'The webhook to {place} has stopped.',
  'notice.webhook.paused_itself.why':
    'The address did not take an event in 12 tries over 24 hours{code, select, none {: it gave no answer} other {: its last answer was {code}}}. No event is sent to it until a person resumes it.',
  'notice.webhook.paused_itself.if_nobody_acts':
    'It stays paused, and the events of that time are not sent later.',
  'notice.webhook.paused_itself.action': 'Mend the address, then resume the webhook.',

  'notice.approval.void.subject': 'Stopped: {name} was voided before sending',
  'notice.approval.void.line': '{name}{product, select, none {} other { for {product}}} was not sent.',
  'notice.approval.void.why':
    'What would have been sent did not match what was approved. Nothing went out, and a security event was recorded.',
  'notice.approval.void.if_nobody_acts': 'Nothing is sent under this approval.',
  'notice.approval.void.action': 'Open the approval to inspect what changed before asking again.',

  'notice.task.send_refused.subject': 'Stopped: “{name}” did not leave',
  'notice.task.send_refused.line': '“{name}”{product, select, none {} other { for {product}}} did not leave.',
  'notice.task.send_refused.why':
    'The send stopped with this note: {cause}. Nothing more is tried until a person acts.',
  'notice.task.send_refused.if_nobody_acts': 'The task keeps waiting for a person.',
  'notice.task.send_refused.action': 'Check what happened at the provider, then try again or skip it.',

  // needs_you
  'notice.approval.requested.subject':
    '{ends_at, select, none {Approve} other {Approve by {ends_at, date}}}: {name}{product, select, none {} other { for {product}}}',
  'notice.approval.requested.line':
    '{name}{product, select, none {} other { for {product}}} waits for your yes.',
  'notice.approval.requested.why':
    '{by, select, none {The platform} other {{by}}} asks for it. {cause, select, no_standing {No standing approval covers it.} standing_paused {The standing approval that would cover it is paused.} never_standing {It is of a kind that always needs a yes for the item.} check {A check flagged it.} second_reader {The second reader did not agree.} agent_text {A coding agent supplied the text.} breakpoint {A breakpoint caught it.} pause {It was held by a pause.} other {It needs a person’s yes.}}',
  'notice.approval.requested.if_nobody_acts':
    '{decided, select, yes {It is released without you on {ends_at, datetime}, as a later version of a set that was approved before.} other {The request expires on {ends_at, datetime}, and nothing is sent. It is never approved without you.}}',
  'notice.approval.requested.action': 'Read exactly what would leave, then approve it or send it back.',

  'notice.standing.proposed.subject': 'Give or decline: a standing approval for {name}, until {until, date}',
  'notice.standing.proposed.line': 'A standing approval is proposed for {name}.',
  'notice.standing.proposed.why':
    '{by, select, none {The supervisor} other {{by}}} proposes it, so that items of this kind do not wait for you one by one until {until, date}.',
  'notice.standing.proposed.if_nobody_acts':
    'It stays a proposal until {ends_at, date}, and items of this kind go on waiting for a yes one by one.',
  'notice.standing.proposed.action': 'Read its scope and its three example drafts, then give or decline it.',

  'notice.standing.ending_soon.subject': 'Renew by {ends_at, date}: the standing approval for {name}',
  'notice.standing.ending_soon.line': 'The standing approval for {name} ends on {ends_at, date}.',
  'notice.standing.ending_soon.why':
    '{count, plural, =0 {Nothing left under it so far.} one {1 item left under it.} other {# items left under it.}} Renewing it is a person’s act.',
  'notice.standing.ending_soon.if_nobody_acts':
    'It is never renewed by default. It ends on {ends_at, datetime}, and what it covered waits for a yes from then on.',
  'notice.standing.ending_soon.action': 'See what went out under it, then renew it or let it end.',

  'notice.thread.reply_sorted.subject': 'Answer: {name} wrote back about {product}',
  'notice.thread.reply_sorted.line': '{name} wrote back about {product} and waits for an answer.',
  'notice.thread.reply_sorted.why':
    'The reply {kind, select, wants_to_go_on {asks to go on} asks_question {asks a question} names_terms {names terms} refers_someone {names someone else to ask} later {asks for a later time} wrong_person {says it is the wrong person} declines {declines} other {needs an answer}}. No answer leaves without your yes.',
  'notice.thread.reply_sorted.if_nobody_acts':
    'The thread keeps waiting. No more automatic emails go to this person.',
  'notice.thread.reply_sorted.action': 'Read the reply, and answer it or change the drafted answer.',

  'notice.thread.needs_reading.subject': 'Read: a reply from {name} about {product}',
  'notice.thread.needs_reading.line': 'A reply from {name} about {product} needs a person to read it.',
  'notice.thread.needs_reading.why': 'The platform could not say with certainty what the reply asks for.',
  'notice.thread.needs_reading.if_nobody_acts':
    'The thread keeps waiting. No more automatic emails go to this person.',
  'notice.thread.needs_reading.action': 'Read the reply and say what it is.',

  'notice.product.profile_proposed.subject': 'Read and confirm: what the platform understood about {product}',
  'notice.product.profile_proposed.line': 'The profile of {product} is ready for you to read.',
  'notice.product.profile_proposed.why':
    '{count, plural, =0 {It has no open question.} one {It has 1 open question.} other {It has # open questions.}} Every draft rests on it.',
  'notice.product.profile_proposed.if_nobody_acts':
    'It is never confirmed without you. Audits and a plan go on after 5 days, and drafts leave out the claims that are still open.',
  'notice.product.profile_proposed.action': 'Read it, answer what is open, and confirm it.',

  'notice.plan_item.proposed.subject': 'Accept or change: “{name}” for {product}',
  'notice.plan_item.proposed.line': 'A plan item is proposed for {product}: “{name}”.',
  'notice.plan_item.proposed.why': 'The supervisor asks to add it to the plan.',
  'notice.plan_item.proposed.if_nobody_acts':
    '{decided, select, yes {The plan item will be accepted automatically on {ends_at, datetime}. Agents can prepare work. Publishing requires separate approval.} other {It will wait for your decision.}}',
  'notice.plan_item.proposed.action': 'Read why it is proposed, then accept it or dispute it.',

  'notice.campaign.proposed.subject': 'Confirm or change: the campaign “{name}” for {product}',
  'notice.campaign.proposed.line': 'A campaign is proposed for {product}: “{name}”.',
  'notice.campaign.proposed.why':
    'It comes with its audience and its places, and starts when it is confirmed.',
  'notice.campaign.proposed.if_nobody_acts':
    '{decided, select, yes {The campaign will be confirmed automatically on {ends_at, datetime} and can start.} other {It will wait for your decision.}}',
  'notice.campaign.proposed.action': 'Read the brief and the audience, then confirm or discard it.',

  'notice.revision.proposed.subject': 'Accept or reject: a change to the campaign “{name}”',
  'notice.revision.proposed.line': 'A change is proposed to the campaign “{name}” for {product}.',
  'notice.revision.proposed.why': 'It rests on what was measured. Its reasons and its risk are on the page.',
  'notice.revision.proposed.if_nobody_acts': decided,
  'notice.revision.proposed.action': 'Read the change and its reasons, then accept, discuss or reject it.',

  'notice.lesson.proposed.subject':
    'Apply or reject: a lesson{product, select, none {} other { from {product}}}',
  'notice.lesson.proposed.line': 'A lesson{product, select, none {} other { from {product}}} is proposed.',
  'notice.lesson.proposed.why': 'It changes how the agents work from now on. Its evidence is on the page.',
  'notice.lesson.proposed.if_nobody_acts': decided,
  'notice.lesson.proposed.action': 'Read the lesson and its evidence, then apply or reject it.',

  // fyi
  'notice.standing.released.subject': 'Went out by itself: {name}',
  'notice.standing.released.line': '{name}{place, select, none {} other { · {place}}}',
  'notice.standing.released.why':
    'Released under a standing approval, after every check and the second reader{leaves_at, select, none {} other {, to leave {leaves_at, datetime}}}.',
  'notice.standing.released.if_nobody_acts': 'Nothing is needed.',
  'notice.standing.released.action': 'See the item.',

  'notice.decision.defaulted.subject':
    '{record, select, plan_item {Accepted automatically} campaign {Campaign confirmed automatically} other {Decided without you}}: “{name}”',
  'notice.decision.defaulted.line': `${kindOfRecord}{product, select, none {} other { for {product}}}: “{name}”`,
  'notice.decision.defaulted.why':
    '{record, select, plan_item {Nobody answered by the deadline. The plan item was accepted on {since, datetime}. Publishing requires separate approval.} product_profile {Drafts are written without the claim, and the question stays open.} other {The platform took its own recommended option on {since, datetime}, since nobody had answered.}}',
  'notice.decision.defaulted.if_nobody_acts': 'It stays as it was decided.',
  'notice.decision.defaulted.action': 'Undo is on its page for as long as it can be undone.',

  'notice.task.needs_person.subject': 'Prepared for you: “{name}”',
  'notice.task.needs_person.line': '“{name}”{place, select, none {} other { · {place}}}',
  'notice.task.needs_person.why':
    'A post by hand is prepared{product, select, none {} other { for {product}}}. It is optional: nothing waits for it.',
  'notice.task.needs_person.if_nobody_acts': 'It is marked as not posted when its time has passed.',
  'notice.task.needs_person.action': 'Open the brief and post it yourself, if you like.',

  'notice.task.due.subject': 'A reminder: “{name}”',
  'notice.task.due.line': '“{name}”{place, select, none {} other { · {place}}} is still there for you',
  'notice.task.due.why': 'This is its one reminder. It is optional: nothing waits for it.',
  'notice.task.due.if_nobody_acts': 'It is marked as not posted when its time has passed.',
  'notice.task.due.action': 'Open the brief and post it yourself, if you like.',

  'notice.placement.live.subject': 'Seen live: {name}{product, select, none {} other { for {product}}}',
  'notice.placement.live.line': 'Live on {name}{product, select, none {} other {, for {product}}}',
  'notice.placement.live.why': 'The platform opened the address and saw it there.',
  'notice.placement.live.if_nobody_acts': 'Nothing is needed. It is looked at again.',
  'notice.placement.live.action': 'See the placement.',

  'notice.insight.saved.subject': 'A result came in for {product}',
  'notice.insight.saved.line':
    'An insight about {product}, {confidence, select, fact {a fact} measured {measured} likely {likely} possible {possible} other {with too few numbers to tell}}',
  'notice.insight.saved.why': 'It says what was seen, why it may be so, and what else could explain it.',
  'notice.insight.saved.if_nobody_acts': 'Nothing is needed.',
  'notice.insight.saved.action': 'Read the insight.',

  'notice.experiment.read.subject': 'A result came in: the listing experiment of {product}',
  'notice.experiment.read.line': 'The result of the listing experiment of {product} on {place}',
  'notice.experiment.read.why': 'The store’s own reading is there.',
  'notice.experiment.read.if_nobody_acts': 'The listing stays as it is.',
  'notice.experiment.read.action': 'Read the result, and choose whether to apply it.',

  'notice.budget.warned.subject':
    'The {period, select, day {daily} other {monthly}} budget of {subject, select, organization {{organization}} product {{name}} campaign {the campaign {name}} agent {an agent} other {a connection}} is 80% spent',
  'notice.budget.warned.line':
    'The {period, select, day {daily} other {monthly}} budget of {subject, select, organization {{organization}} product {{name}} campaign {the campaign {name}} agent {an agent} other {a connection}} is 80% spent.',
  'notice.budget.warned.why': 'What the agents spend at the model providers is counted against it.',
  'notice.budget.warned.if_nobody_acts':
    'Work goes on. At 100% the runs under it stop with what they have, until the next {period, select, day {day} other {month}}.',
  'notice.budget.warned.action': 'See what was spent on Control. An admin can change the budget there.',

  // unnamedNotices (Ch 28 section 8.1)
  'notice.chat.question_asked.subject': 'Question: {name}{product, select, none {} other { for {product}}}',
  'notice.chat.question_asked.line':
    'An agent asked a question{product, select, none {} other { about {product}}}: {name}.',
  'notice.chat.question_asked.why': 'The agent paused this thread until a person answers.',
  'notice.chat.question_asked.if_nobody_acts': 'The thread keeps waiting for your answer.',
  'notice.chat.question_asked.action': 'Open the chat and reply to the question.',

  'notice.pull_request.opened.subject':
    'Review: pull request {name}{product, select, none {} other { for {product}}}',
  'notice.pull_request.opened.line':
    'Pull request {name}{product, select, none {} other { for {product}}} is open.',
  'notice.pull_request.opened.why':
    'It waits for review and merge{place, select, none {} other { on {place}}}.',
  'notice.pull_request.opened.if_nobody_acts':
    'It stays open until reviewed, merged or closed{ends_at, select, none {} other {, closing on {ends_at, date}}}.',
  'notice.pull_request.opened.action':
    'Open the placement, review the pull request, and merge it if it fits.',

  'notice.issue_reply.prepared.subject':
    'Review reply: “{name}”{product, select, none {} other { for {product}}}',
  'notice.issue_reply.prepared.line':
    'An issue reply is prepared{product, select, none {} other { for {product}}}: “{name}”.',
  'notice.issue_reply.prepared.why':
    'The draft passed checks and waits for the maintainer to review and post it.',
  'notice.issue_reply.prepared.if_nobody_acts': 'Nothing is posted. The task keeps waiting for you.',
  'notice.issue_reply.prepared.action': 'Open the draft, adjust it if needed, and post it yourself.',

  'notice.search.manual_action.subject': 'Stopped: search manual action for {product}',
  'notice.search.manual_action.line': 'A search manual action was reported for {product}.',
  'notice.search.manual_action.why': 'A search engine flagged the site for manual action.',
  'notice.search.manual_action.if_nobody_acts':
    'The notice stays open until a person inspects and resolves the issue.',
  'notice.search.manual_action.action': 'Open Search details and review the manual action notice.',

  'notice.metric_source.at_risk.subject': 'Stopped: metric source {name} is at risk',
  'notice.metric_source.at_risk.line':
    'The metric source {name}{product, select, none {} other { for {product}}} is at risk.',
  'notice.metric_source.at_risk.why':
    'It has had no successful collection run within a quarter of its retention window{since, select, none {} other {, since {since, datetime}}}.',
  'notice.metric_source.at_risk.if_nobody_acts': 'Older metrics may be lost before collection recovers.',
  'notice.metric_source.at_risk.action':
    'Open the product numbers or data settings and reconnect or re-run the source.',

  date: '{at, date}',
  moment: '{at, datetime}',

  // Around every email
  'mail.chip.stop': words['urgency.stop'],
  'mail.chip.needs_you': words['urgency.needs_you'],
  'mail.open': 'Open it',
  'mail.leave': 'Or leave it until a date',
  'mail.standing': 'See the standing approval',
  'mail.block.happened': 'What was sent, and what came back',
  'mail.block.asked': 'What the page asks',
  'mail.block.provider': 'What the provider said',
  'mail.block.what': 'Exactly what would leave',
  'mail.block.proposed': 'What is proposed',
  'mail.block.scope': 'What it would cover',
  'mail.block.reply': 'The reply',
  'mail.block.questions': 'The open questions',
  'mail.block.answer': 'The drafted answer',
  'mail.block.runs': 'What still runs',
  'mail.block.one_thing': 'The one thing to do',
  'mail.block.nobody': 'If nobody acts',
  'mail.block.do_nothing': 'What happens if you do nothing',
  'mail.block.also': 'With it comes a proposed standing approval',
  'mail.outside': 'Text from outside, not from SuperSEO',
  'mail.outside.from': '{from}, text from outside',
  'mail.runs.until': 'Everything else. {organization} runs alone until {until, date}.',
  'mail.runs.rest': 'Everything else of {organization}.',
  'mail.runs.reading': 'Reading, measuring and drafting go on. Nothing leaves.',
  'mail.released':
    '{count, plural, one {1 item left under it before it paused.} other {# items left under it before it paused.}}',
  'mail.more_messages':
    'This is the first of {count, plural, one {1 email} other {# emails}}. All of them, the people and the dates are on the approval page.',
  'mail.also.text':
    'It would let items like this one leave without waiting for you. It is given on its own page, or not at all.',
  'mail.top.still':
    'Still stopped, {hours, plural, =0 {less than an hour} one {1 hour} other {# hours}}. {then}',
  'mail.top.still_days': 'Still stopped, {days, plural, one {1 day} other {# days}}. {then}',
  'mail.top.expires': 'Expires {ends_at, datetime}.',
  'mail.top.decided': 'Will be decided without you {ends_at, datetime}.',
  'mail.top.waits': 'Still waits for you.',
  'mail.top.told_first':
    '{people} {count, plural, one {was} other {were}} told first. Nobody has acted since {since, datetime}.',
  'mail.next.backup':
    'After 4 hours it also goes to {person}, the backup person of {organization}. After 24 hours it goes to every owner.',
  'mail.next.owners': 'After 24 hours it goes to every owner of {organization}.',
  'mail.repeat.stop':
    'This notice repeats after 1 hour and after 4 hours, then once a day, until someone acts.',
  'mail.repeat.handoff':
    'This notice repeats after 5 and after 20 minutes, because the session closes after 60.',
  'mail.repeat.once': 'One reminder follows, on {at, datetime}.',
  'mail.nothing_here':
    'Nothing is approved from this email. Its links open SuperSEO and ask for your sign-in.',
  'mail.sent_to': 'Sent to {email} because {why}.',
  'mail.because.owner': 'this is yours',
  'mail.because.approver': 'you may decide it in {organization}',
  'mail.because.backup': 'you are the backup person of {organization}',
  'mail.because.org_owner': 'you are an owner of {organization}',
  'mail.last_channel': 'The last way by which a stop reaches you cannot be switched off.',
  'mail.settings': 'Change what reaches you',
  'mail.many.subject.stop': 'Stopped: {count} things of {organization}',
  'mail.many.subject.needs_you':
    '{ends_at, select, none {} other {By {ends_at, date}: }}{count} things need your yes at {organization}',
  'mail.many.title.stop': '{count} things have stopped.',
  'mail.many.title.needs_you': '{count} things wait for your yes.',
  'mail.many.why': 'They were asked in one go, so they come in one email. Each is decided by itself.',
  'mail.by': 'by {ends_at, date}',

  // Push
  'push.title.stop': 'Stop · {organization}',
  'push.title.needs_you': 'Needs you · {organization}',
  'push.many.stop': '{count} things have stopped.',
  'push.many.needs_you': '{count} things wait for your yes.',
  'push.still': 'Still stopped: {line}',
  'push.test.title': 'SuperSEO',
  'push.test.line': 'This is your test. Notices reach this device.',

  // Exact text
  'field.from': 'From',
  'field.to': 'To',
  'field.subject': 'Subject',
  'field.place': 'Place',
  'field.when': 'When',
  'field.people': 'People',
  'field.caps': 'At most',
  'field.budget': 'Budget',
  'field.until': 'Until',
  'field.kind': 'Kind',
  'field.removed': 'Removed by',
  'field.question': 'Open question {n}',
  'kind.post_api': 'Posts through the place’s own API',
  'kind.reply_api': 'Replies through the place’s own API',
  'kind.review_reply': 'Replies to store reviews',
  'kind.email_first': 'First emails and their follow-ups',
  'kind.email_answer': 'Answers to replies',
  'kind.listing_change': 'Changes to a listing',
  'kind.directory_form': 'Directory forms',
  'kind.browser_post': 'Posts and replies through the browser',
  'caps.day': '{count} a day',
  'caps.week': '{count} a week',

  // The digest
  'digest.subject.alone':
    'Runs alone until {until, date}.{first, select, none {} other { First stop: {first, date}, {what}}}',
  'digest.subject.stopped': '{organization}: what stopped, and what went out by itself',
  'digest.subject.none': '{organization}: what happened since the last digest',
  'digest.subject.review': 'Your weekly review is ready, about 15 minutes',
  'digest.eyebrow': 'Daily digest · {at, date}',
  'digest.eyebrow.review': 'Weekly review · {at, date}',
  'digest.products': '{organization} · {count, plural, one {1 product} other {# products}}',
  'digest.title.alone': '{organization} runs alone until {until, date}.',
  'digest.title.none': '{organization} has no planned outward work that runs by itself.',
  'digest.first': 'First stop: {first, date}, {what}.',
  'digest.first.soon': 'That is less than 2 days away.',
  'digest.move': 'What moves it: {move}',
  'digest.product.until': 'Until {until, date}',
  'digest.product.none': 'No date',
  'digest.product.stopped': 'Stopped: {what}{who, select, none {} other {. It waits for {who}}}',
  'digest.needs_you': 'Needs you',
  'digest.needs_you.none': 'Nothing waits for you.',
  'digest.stopped': 'Has stopped, and nobody has acted',
  'digest.left': 'Left until {until, date} by {by}. Nothing nudges before then.',
  'digest.since': 'since {since, date}',
  'digest.went_out': 'Went out by itself',
  'digest.went_out.none': 'Nothing went out by itself since the last digest.',
  'digest.went_out.at': '{count, plural, one {1 item} other {# items}} · {place}',
  'digest.held':
    '{count, plural, one {1 item was held for a person} other {# items were held for a person}}: {checks, plural, =0 {} one {1 by a check} other {# by a check}}{both, select, yes {, } other {}}{readers, plural, =0 {} one {1 by the second reader} other {# by the second reader}}.',
  'digest.decided': 'Decided without you',
  'digest.decided.none': 'None since the last digest.',
  'digest.decided.undo': 'Each can be undone on its page for as long as it can.',
  'digest.info': 'For your information',
  'digest.more': 'and {count} more',
  'digest.review': 'The weekly review',
  'digest.review.went_out': '{count, plural, one {1 item} other {# items}} went out by itself',
  'digest.review.decided': '{count, plural, one {1 decision was} other {# decisions were}} taken without you',
  'digest.review.renew':
    '{count, plural, one {1 standing approval} other {# standing approvals}} to renew, to give or to resume',
  'digest.review.questions': '{count, plural, one {1 open question} other {# open questions}}',
  'digest.review.by_hand': '{count, plural, one {1 optional post by hand} other {# optional posts by hand}}',
  'digest.open': 'Open today',
  'digest.start': 'Start the review, about 15 minutes',
  'digest.footer.daily':
    'This digest comes every day at {time}, your time, on days when there is something in it. What needs you later in the day reaches you by its own notice.',
  'digest.footer.review':
    'Your weekly review is on {day, select, monday {Mondays} tuesday {Tuesdays} wednesday {Wednesdays} thursday {Thursdays} friday {Fridays} saturday {Saturdays} other {Sundays}}.',
  'digest.footer.sent': 'Sent to {email}.',
  'digest.settings': 'Change the time, or what arrives',
} as const satisfies Record<string, string>;

export type NotifierWordKey = keyof typeof notifierEn;
export type NotifierCatalog = Readonly<Record<NotifierWordKey, string>>;

export const notifierCatalogs: Readonly<Record<Locale, NotifierCatalog>> = { en: notifierEn };

let pseudoNotifierCache: NotifierCatalog | undefined;

export function getNotifierCatalog(locale: AnyLocale): NotifierCatalog {
  if (locale === pseudoLocale.key) {
    pseudoNotifierCache ??= Object.fromEntries(
      Object.entries(notifierEn).map(([key, text]) => [key, pseudoIcuText(text)]),
    ) as NotifierCatalog;
    return pseudoNotifierCache;
  }
  return notifierCatalogs[sourceLocale(locale)] ?? notifierEn;
}

export type NotifierValue = string | number | Date | null | undefined;
export type NotifierValues = Readonly<Record<string, NotifierValue>>;

function closing(text: string, from: number): number {
  let depth = 1;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '{') depth += 1;
    else if (text[at] === '}') depth -= 1;
    if (depth === 0) return at;
  }
  throw new Error(`A brace is not closed: ${text}`);
}

function choices(text: string): Map<string, string> {
  const found = new Map<string, string>();
  let at = 0;
  for (;;) {
    const open = text.indexOf('{', at);
    if (open === -1) return found;
    const close = closing(text, open + 1);
    found.set(text.slice(at, open).trim(), text.slice(open + 1, close));
    at = close + 1;
  }
}

const MAX_DATE_FORMATS = 128;
const dateFormats = new Map<string, Intl.DateTimeFormat>();

export function formatNotifierWhen(
  at: Date,
  form: 'date' | 'time' | 'datetime',
  intl: string,
  zone: string,
): string {
  const cacheKey = `${intl} ${zone} ${form}`;
  let formatter = dateFormats.get(cacheKey);
  if (formatter !== undefined) {
    // Refresh insertion order so frequently used zones stay cached.
    dateFormats.delete(cacheKey);
    dateFormats.set(cacheKey, formatter);
  } else {
    formatter = new Intl.DateTimeFormat(intl, {
      timeZone: zone,
      ...(form === 'time' ? {} : { weekday: 'short', day: 'numeric', month: 'short' }),
      ...(form === 'date' ? {} : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    });
    if (dateFormats.size >= MAX_DATE_FORMATS) {
      const oldestKey = dateFormats.keys().next().value;
      if (oldestKey !== undefined) dateFormats.delete(oldestKey);
    }
    dateFormats.set(cacheKey, formatter);
  }
  const text = formatter.format(at);
  return intl === 'en-GB' ? text.replace(/^(\w{3}),/, '$1').replace(/ at /, ', ') : text;
}

export function formatNotifierIcu(
  message: string,
  values: NotifierValues,
  intl: string,
  zone: string,
): string {
  let made = '';
  let at = 0;
  while (at < message.length) {
    const open = message.indexOf('{', at);
    if (open === -1) return made + message.slice(at);
    made += message.slice(at, open);
    const close = closing(message, open + 1);
    made += formatSlot(message.slice(open + 1, close), values, intl, zone);
    at = close + 1;
  }
  return made;
}

function formatSlot(text: string, values: NotifierValues, intl: string, zone: string): string {
  const [name = '', kind, ...rest] = text.split(',');
  const value = values[name.trim()];
  switch (kind?.trim()) {
    case undefined:
      if (value === null || value === undefined) return '';
      if (value instanceof Date) return formatNotifierWhen(value, 'datetime', intl, zone);
      return typeof value === 'number' ? new Intl.NumberFormat(intl).format(value) : value;
    case 'date':
    case 'time':
    case 'datetime': {
      if (value === null || value === undefined) return '';
      const moment = value instanceof Date ? value : new Date(value);
      return Number.isNaN(moment.getTime())
        ? ''
        : formatNotifierWhen(moment, kind.trim() as 'date', intl, zone);
    }
    case 'plural': {
      const n = Number(value ?? 0);
      const forms = choices(rest.join(','));
      const chosen =
        forms.get(`=${n}`) ?? forms.get(new Intl.PluralRules(intl).select(n)) ?? forms.get('other');
      const counted = new Intl.NumberFormat(intl).format(n);
      return formatNotifierIcu((chosen ?? '').replaceAll('#', counted), values, intl, zone);
    }
    case 'select': {
      const forms = choices(rest.join(','));
      const key = value === null || value === undefined || value === '' ? 'none' : String(value);
      return formatNotifierIcu(forms.get(key) ?? forms.get('other') ?? '', values, intl, zone);
    }
    default:
      throw new Error(`Not a form of the catalog: ${text}`);
  }
}

export function formatNotifierMessage(
  locale: AnyLocale,
  key: NotifierWordKey,
  values: NotifierValues = {},
  zone = 'UTC',
): string {
  const catalog = getNotifierCatalog(locale);
  const { intl } = localeEntry(locale);
  return formatNotifierIcu(catalog[key], values, intl, zone);
}
