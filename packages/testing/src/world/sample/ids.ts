/**
 * The fixed ids of the records of the sample that others name: a test, a walk through the app, a picture of a
 * screen. The same in every database, because each is made from the words here.
 */
import { fixedId } from '../../ids.ts';

const named = <const Names extends readonly string[]>(kind: string, names: Names) =>
  Object.fromEntries(names.map((name) => [name, fixedId(kind, name)])) as {
    readonly [Name in Names[number]]: string;
  };

/** Three products at work and one that was archived, of Codonic, and the one of Tidewater. */
export const products = {
  ...named('product', ['mrfix', 'pad', 'hopsesh', 'tabkeeper']),
  driftlog: fixedId('product', 'driftlog'),
} as const;

export const sources = named('product_source', [
  'mrfix_site',
  'mrfix_docs',
  'mrfix_changelog',
  'mrfix_repository',
  'mrfix_one_pager',
  'mrfix_deck',
  'pad_site',
  'pad_app_store',
  'pad_play',
  'pad_demo',
  'hopsesh_repository',
  'hopsesh_site',
  'tabkeeper_store',
  'driftlog_site',
  'driftlog_repository',
]);

export const facts = named('fact', [
  'reviews_a_set',
  'reads_pdf',
  'finding_links',
  'checks_across',
  'takes_12_minutes',
  'two_languages',
  'try_one_project',
  'no_training',
  'stored_in_eu',
  'exports',
  'made_by',
  'studios_3_to_20',
  'clashes',
  'price',
  'reads_dwg',
  'old_languages',
  'pad_pressure',
  'pad_both_stores',
  'pad_latency',
  'pad_no_account',
  'hopsesh_agents',
  'hopsesh_licence',
  'hopsesh_local',
  'driftlog_buoys',
  'driftlog_offline',
]);

export const audiences = named('audience', [
  'small_studios',
  'qa_leads',
  'consultancies',
  'nordic_studios',
  'artists',
  'teachers',
  'agent_users',
  'harbour_crews',
]);

export const agents = {
  ...named('agent', ['orchestrator', 'mrfix', 'pad', 'hopsesh', 'studio_reader']),
  tidewater: fixedId('agent', 'tidewater orchestrator'),
  driftlog: fixedId('agent', 'driftlog'),
} as const;

export const files = named('file', [
  'one_pager',
  'deck',
  'export',
  'capture',
  'trace',
  'screenshot',
  'video',
]);

export const connections = named('connection', [
  'github',
  'search_console',
  'analytics',
  'bing',
  'app_store',
  'google_play',
  'linkedin',
  'bluesky',
  'mastodon',
  'youtube',
  'x',
  'dev_to',
  'gmail_dana',
  'gmail_omar',
  'tidewater_github',
  'tidewater_search',
  'tidewater_gmail',
]);

export const accounts = named('account', [
  'reddit_dana',
  'hacker_news_dana',
  'product_hunt_dana',
  'linkedin_dana',
  'x_codonic',
  'bluesky_hopsesh',
  'mastodon_hopsesh',
  'youtube_codonic',
  'dev_to_codonic',
  'google_play_codonic',
  'app_store_codonic',
]);

export const runners = named('runner', ['office', 'studio_laptop', 'old_mac']);

export const profiles = named('browser_profile', [
  'play_runner',
  'play_cloud',
  'reddit_runner',
  'reddit_cloud',
]);

export const campaigns = named('campaign', [
  'small_studios',
  'nordic',
  'artists',
  'play_reviews',
  'launch',
  'mrfix_autumn',
  'harbours',
]);

export const planItems = named('plan_item', [
  'crawl_basics',
  'demo_form',
  'qa_guide',
  'pricing_page',
  'qa_page',
  'refresh_guide',
  'comparison',
  'clash_page',
  'baseline',
  'questions_answers',
  'review_pages',
  'agent_readiness',
  'listen_architecture',
  'thread_answers',
  'linkedin_series',
  'talk',
  'tools_directory',
  'startup_directory',
  'software_directory',
  'ask_customers',
  'domain_checks',
  'nordic_first',
  'consultancies_first',
  'pad_experiment',
  'pad_reviews',
  'pad_ipad',
  'pad_locale',
  'pad_x',
  'pad_video',
  'hop_readme',
  'hop_show_hn',
  'hop_notes',
  'hop_bluesky',
  'hop_homebrew',
  'hop_reddit',
  'drift_guide',
  'drift_list',
]);

export const tasks = named('task', [
  'linkedin_post',
  'nordic_replies',
  'thread_answers',
  'listing_form',
  'qa_page',
  'read_window',
  'second_wave',
  'pad_experiment_b',
  'pad_console',
  'pad_ipad_answer',
  'pad_reviews',
  'pad_experiment_a',
  'pad_x_post',
  'pad_video',
  'pad_connect',
  'hop_show_hn',
  'hop_launch_posts',
  'hop_readme',
  'hop_release_notes',
  'hop_mastodon',
  'hop_thread',
  'qa_guide',
  'tools_directory',
  'demo_form',
  'price_question',
  'forum_reply',
  'price_page_old',
  'unsorted_reply',
  'lesson_review',
  'challenge',
  'drift_guide',
  'drift_thread',
]);

export const drafts = named('draft', [
  'linkedin_post',
  'play_experiment_b',
  'launch_posts',
  'launch_mastodon',
  'show_hn_brief',
  'studio_answer',
  'studio_answer_two',
  'qa_page',
  'bluesky_reply',
  'play_review_reply',
  'mastodon_note',
  'x_curve',
  'devto_article',
  'forum_price',
  'readme_fix',
  'pad_promo',
  'x_plain',
  'ipad_answer',
  'studio_formats',
  'mastodon_fix',
  'old_comparison',
  'bluesky_thread',
  'example_one',
  'example_two',
  'example_three',
  'approved_text',
  'nordlys_answer',
  'vindfang_answer',
  'bluesky_note',
  'hopsesh_reply_one',
  'hopsesh_reply_two',
  'review_one',
  'review_two',
  'review_three',
  'x_one',
  'x_two',
  'x_three',
  'drift_guide',
  'drift_post',
]);

export const approvals = named('approval', [
  'second_wave',
  'linkedin_post',
  'play_experiment_b',
  'launch_posts',
  'bluesky_reply',
  'play_review_reply',
  'mastodon_note',
  'x_curve',
  'devto_article',
  'pad_promo',
  'x_plain',
  'studio_formats',
  'mastodon_fix',
  'bluesky_thread',
  'wave_one',
  'danish_pilot',
  'listing_form',
  'refused_post',
  'approved_waiting',
  'export_all',
  'drift_post',
  'press',
  'vindfang_answer',
  'bluesky_note',
  'hopsesh_reply_one',
  'hopsesh_reply_two',
  'review_one',
  'review_two',
  'review_three',
  'x_one',
  'x_two',
  'x_three',
]);

export const standing = named('standing_approval', [
  'hopsesh_bluesky',
  'pad_reviews',
  'pad_x',
  'hopsesh_mastodon',
  'mrfix_email',
  'old_dev_to',
  'declined_reddit',
]);

export const placements = named('placement', [
  'bluesky_reply',
  'play_review',
  'mastodon_note',
  'x_plain',
  'bluesky_thread',
  'mastodon_fix',
  'studio_forum',
  'linkedin_first',
  'linkedin_second',
  'tools_directory',
  'qa_guide',
  'readme_pull_request',
  'startup_directory',
  'devto',
  'reddit_answer',
  'drift_guide',
  'bluesky_note',
]);

export const links = named('link', [
  'guide_linkedin',
  'guide_forum',
  'linkedin_first',
  'directory',
  'bluesky',
  'reddit',
  'app_store_blog',
  'play_blog',
  'short_demo',
  'retired',
  'drift',
]);

export const runs = named('run', [
  'balance',
  'pad_sweep',
  'mrfix_replies',
  'sort_replies',
  'price_drafts',
  'console_read',
  'answers_moved',
  'hop_sweep',
  'readme_audit',
  'review_pages',
  'compare_apps',
  'show_hn',
  'forum_refused',
  'linkedin',
  'experiment_b',
  'second_wave',
  'bluesky_release',
  'review_release',
  'mrfix_plan',
  'learner_mrfix',
  'learner_hopsesh',
  'stopped',
  'queued',
  'reviewer_linkedin',
  'operator_console',
  'weekly_analyst',
  'studio_reader',
  'drift_plan',
  'drift_listener',
  'operator_store_search',
  'operator_reddit',
  'operator_directory',
  'price_question_chat',
]);

export const threads = named('chat_thread', [
  'clash_dispute',
  'plan_qa',
  'nordic_timing',
  'pad_reviews',
  'orchestrator_budget',
  'shared_launch',
  'archived',
  'lin_private',
  'drift',
]);

export const leads = named('lead', [
  'nordlys',
  'linje_nord',
  'vindfang',
  'lyngmo',
  'kvist',
  'sju_soyler',
  'holmen',
  'trade_magazine',
  'granitt',
  'havblik',
  'papirfly',
  'bjork_betong',
  'kant',
  'stille_hav',
  'kaldfjord',
  'awesome_list',
  'drift_marina',
]);

export const mailboxes = named('mailbox', ['dana_reach', 'omar_reach', 'ravi_harbour']);

export const sequences = named('sequence', [
  'nordic',
  'second_wave',
  'trade_press',
  'consultancies',
  'second_look',
  'danish',
]);

export const mailThreads = named('mail_thread', [
  'nordlys',
  'linje_nord',
  'vindfang',
  'lyngmo',
  'kvist',
  'havblik',
  'trade_magazine',
  'unsorted',
  'drift',
]);

export const insights = named('insight', [
  'answers_up',
  'search_up',
  'email_started',
  'pad_dip',
  'hop_cloners',
  'disputed',
  'old',
  'drift',
]);

export const revisions = named('revision', [
  'move_effort',
  'launch_day',
  'accepted',
  'rejected',
  'undone',
  'drift',
]);

export const lessons = named('org_lesson', [
  'proposed',
  'mastodon_install_line',
  'weekday_notes',
  'best_of_pages',
  'open_with_the_finding',
  'reddit_two_a_week',
  'first_email_days',
  'listing_at_14_days',
  'guide_is_cited',
  'rejected',
  'expired',
  'drift',
]);

export const sessions = named('browser_session', [
  'console_read',
  'listing_form',
  'thread_live',
  'reddit_reading',
  'store_search',
  'directory_captcha',
  'queued',
  'cancelled',
]);

export const handoffs = named('handoff', ['sms_code', 'captcha', 'returned']);

export const recordings = named('recording', [
  'store_search',
  'reddit_reading',
  'console_read',
  'directory_captcha',
]);

export const storeExperiments = named('store_experiment', ['screenshots', 'short_description', 'icon']);
export const storeListings = named('store_listing', ['app_store', 'play', 'play_de']);
export const promptSets = named('prompt_set', ['mrfix', 'mrfix_next', 'pad', 'hopsesh', 'driftlog']);
export const prompts = named('prompt', [
  'small_studio',
  'shortlist',
  'clashes',
  'alternatives',
  'what_is',
  'pad_cheap',
  'pad_what_is',
  'hop_move',
  'drift_log',
]);
export const abuseFlags = named('abuse_flag', ['bounces', 'near_duplicates']);
export const supportSessions = named('support_session', ['open', 'told', 'wrote', 'old']);

export const instructions = named('instruction', [
  'organization',
  'mrfix',
  'pad',
  'hopsesh',
  'drafter',
  'analyst',
  'drift',
]);

export const proposals = named('learning_proposal', [
  'retire_llms_file',
  'reddit_api_closes',
  'answer_first_issue',
  'best_of_pages',
  'approved',
  'rejected',
  'rolled_back',
]);

export const notifications = named('notification', [
  'handoff',
  'mastodon_paused',
  'mailbox_paused',
  'second_wave',
  'linkedin_post',
  'experiment_b',
  'launch_posts',
  'interested_reply',
  'fact_question',
  'lesson_applied',
  'released',
  'insight',
  'drift',
]);

export const webhooks = named('webhook', ['main', 'leads', 'old']);

export const knowledge = named('knowledge_item', [
  'checkable_facts',
  'one_change',
  'person_writes',
  'review_directories',
  'slow_ramp',
  'maker_first',
  'llms_file',
]);
