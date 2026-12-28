/** `placement` of the main registry: What went out, and where */
import { z } from 'zod';
import { opportunityStateSchema } from '../../manifest/machines/opportunity.ts';
import { placementStateSchema } from '../../manifest/machines/placement.ts';
import { standingKindSchema } from '../../manifest/standing-kinds.ts';
import { taskKindSchema } from '../../manifest/task-kinds.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { rowsFileSchema, rowsFormatSchema } from './file.ts';
import { linkFormSchema, linkSchema } from './link.ts';
import { placeRefSchema } from './task.ts';

export const placementRouteSchema = z.enum(['api', 'browser', 'by_hand', 'pull_request']);
const verifiedBySchema = z.enum(['api', 'listener', 'person']);

/**
 * How it was released: a person's yes for the item, a standing approval, the person's own hand, the merge of
 * its pull request, or a form that needs no sign-in and therefore no approval (chapter 13 section 7).
 */
export const releasedHowSchema = z.enum(['item', 'standing', 'by_hand', 'pull_request', 'open_form']);

const clicksSchema = z.strictObject({
  /** Null: it cannot be said, and `why_none` says why. Never a zero in its place. */
  value: z.int().nonnegative().nullable(),
  /** The platform counts a short link, and analytics the sessions that carry the tag. */
  counted_by: z.enum(['analytics', 'platform']).nullable(),
  /** `not_read`: analytics is connected, and nobody has read it yet. */
  why_none: z.enum(['no_link', 'not_connected', 'not_read']).nullable(),
});

const placementFields = {
  id: idSchema,
  /** Null only after the product was deleted. */
  product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  campaign: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  task_id: idSchema.nullable(),
  task_kind: taskKindSchema.nullable(),
  /** The conversation that it answers. */
  opportunity_id: idSchema.nullable(),
  /** What it is: the title of its text, or of its task. Null: it was never a task. */
  title: z.string().nullable(),
  venue_id: idSchema,
  place: placeRefSchema,
  account: z.strictObject({ id: idSchema, handle: z.string(), label: z.string() }).nullable(),
  route: placementRouteSchema,
  url: z.string(),
  /** The address is that of a page with more on it, such as the listing whose review was answered. */
  is_shared_url: z.boolean(),
  /** The placement in whose thread it is a reply. That one is not counted against the pace. */
  parent_placement_id: idSchema.nullable(),
  is_promotional: z.boolean(),
  posted_at: timestampSchema,
  /** The person who posted it by hand. Null: the platform. */
  posted_by: actorSchema.nullable(),
  released: z.strictObject({
    how: releasedHowSchema,
    approval_id: idSchema.nullable(),
    standing_approval: z.strictObject({ id: idSchema, kind: standingKindSchema }).nullable(),
  }),
  state: placementStateSchema,
  /** How it is known to be live: the network's API, the Listener, or a person said so. */
  verified_by: verifiedBySchema.nullable(),
  live_verified_at: timestampSchema.nullable(),
  last_checked_at: timestampSchema.nullable(),
  next_check_at: timestampSchema.nullable(),
  /** Null: nobody compared it with the approved text yet. */
  differs_from_approved: z.boolean().nullable(),
  removed: z
    .strictObject({
      at: timestampSchema,
      by_whom: z.string().nullable(),
      reason: z.string().nullable(),
      rule: z.string().nullable(),
    })
    .nullable(),
  pull_request: z
    .strictObject({
      number: z.int().positive(),
      state: z.enum(['open', 'merged', 'closed']),
      /** When the platform closes it, if nobody merged it. */
      closes_at: timestampSchema.nullable(),
    })
    .nullable(),
  link_id: idSchema.nullable(),
  link: z.strictObject({ id: idSchema, form: linkFormSchema, tag: z.string(), url: z.string() }).nullable(),
  clicks: clicksSchema,
  /** People who answered under it, without the notes of moderators. */
  conversations: z.int().nonnegative(),
};

/** A placement in a list. */
export const placementSchema = z.strictObject(placementFields);

const countsSchema = {
  total: z.int().nonnegative(),
  recorded: z.int().nonnegative(),
  live: z.int().nonnegative(),
  not_found: z.int().nonnegative(),
  removed: z.int().nonnegative(),
  /** Those that can be counted. Null: none of them can. */
  clicks: z.int().nonnegative().nullable(),
  conversations: z.int().nonnegative(),
};
/** The whole filter in numbers, and each route in it. */
export const placementSummarySchema = z.strictObject({
  ...countsSchema,
  routes: z.array(z.strictObject({ route: placementRouteSchema, ...countsSchema })),
});

/** One look at the address. The check writes it to `placements.checks`, the oldest first. */
export const placementCheckSchema = z.strictObject({
  at: timestampSchema,
  found: z.boolean(),
  by: verifiedBySchema,
  /** What did not agree, in the words of the check. */
  note: z.string().nullable(),
});

export const placementReplyKindSchema = z.enum([
  'question',
  'objection',
  'thanks',
  'fault_report',
  'hostile',
  'moderator_note',
]);

/**
 * A reply under a placement. The words and the name of whoever wrote it are text from outside, and stand in
 * the answer's `outside` under the address of the reply.
 */
export const placementReplySchema = z.strictObject({
  /** The conversation as `Opportunities` has it. */
  opportunity_id: idSchema,
  placement_id: idSchema,
  /** Null: the Sorter has not read it. */
  kind: placementReplyKindSchema.nullable(),
  state: opportunityStateSchema,
  url: z.string(),
  language: z.string().nullable(),
  posted_at: timestampSchema.nullable(),
  seen_at: timestampSchema,
  /** The task to answer it. */
  task_id: idSchema.nullable(),
});

/** What was read back at the address. */
const evidenceSchema = z.strictObject({
  /** The address that was read. */
  url: z.url().max(2000),
  /** The words found there. They are text from outside. */
  passage: z
    .strictObject({
      quote: z.string().min(1).max(4000),
      from: z.string().max(300),
      source: z.string().max(2000),
      read_at: timestampSchema,
    })
    .optional(),
  /** The file with the captured page. */
  capture_id: idSchema.optional(),
});

/** A reply as it stands under a post of ours. */
const seenReplySchema = z.strictObject({
  quote: z.string().min(1).max(8000),
  from: z.string().max(300),
  source: z.string().max(2000),
  read_at: timestampSchema,
  /** The name of whoever wrote it there. Null: the page shows none. */
  author: z.string().max(300).nullable().default(null),
});

export const placementFullSchema = placementSchema.extend({
  /** The text as it was approved, or as the task showed it. Null: there is none. */
  text: z
    .strictObject({
      draft_id: idSchema,
      version_id: idSchema,
      version: z.int().positive(),
      kind: z.enum(['text', 'brief']),
      body: z.string().nullable(),
      fields: z.record(z.string(), z.unknown()).nullable(),
    })
    .nullable(),
  /** Whether the text as found is in `outside`. */
  has_live_text: z.boolean(),
  /** For a post by hand: how far its text is from the suggestion, from 0, the same, to 1. */
  suggestion_distance: z.number().min(0).max(1).nullable(),
  /** The captured page, for `file.get`. */
  capture_id: idSchema.nullable(),
  /** Where the evidence was read, and by which run. Its words are in `outside`. */
  evidence: z.strictObject({ url: z.string(), run_id: idSchema.nullable() }).nullable(),
  checks: z.array(placementCheckSchema),
  /** Checks in a row that did not find it, and since when. */
  missed_checks: z.int().nonnegative(),
  first_missed_at: timestampSchema.nullable(),
  whole_link: linkSchema.nullable(),
  /** The newest first, 20 at most. `placement.reply_list` has all. */
  replies: z.array(placementReplySchema),
  /** Its thread is read until then. */
  replies_until: timestampSchema.nullable(),
  recorded: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  /** The member who said that it is there. */
  verified: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** The newest first. */
  history: z.array(
    z.strictObject({
      at: timestampSchema,
      what: z.string(),
      from: placementStateSchema.nullable(),
      to: placementStateSchema.nullable(),
      by: actorSchema.nullable(),
    }),
  ),
});

/** What `placement.list` and `placement.export` filter by. */
const filterFields = {
  product_id: idSchema.optional(),
  venue_id: idSchema.optional(),
  /** Every place of a network: `reddit`. */
  network: z.string().max(100).optional(),
  campaign_id: idSchema.optional(),
  task_id: idSchema.optional(),
  account_id: idSchema.optional(),
  route: placementRouteSchema.optional(),
  states: z.array(placementStateSchema).min(1).optional(),
  released: releasedHowSchema.optional(),
  /** What left under this standing approval. */
  standing_approval_id: idSchema.optional(),
  /** Posted on this day of the organization or later. */
  posted_from: dateSchema.optional(),
  /** Posted on this day of the organization or before. */
  posted_to: dateSchema.optional(),
};

export default mainContracts('placement', {
  'placement.list': operation({
    input: z.strictObject({
      ...pageFields,
      ...filterFields,
    }),
    /** The newest post first. */
    output: pageOf(placementSchema).extend({
      /** Everything that the filter finds. Null on a later page, which has the same. */
      summary: placementSummarySchema.nullable(),
    }),
  }),

  'placement.get': operation({
    input: z.strictObject({ placement_id: idSchema }),
    output: placementFullSchema,
  }),

  'placement.record': operation({
    input: z.strictObject({
      /** The public address of the post. */
      url: z.url({ protocol: /^https?$/ }).max(2000),
      /** The task that this closes. Without one, name the product and the place. */
      task_id: idSchema.optional(),
      /** The draft or the brief it was made from. Left out: that of the task. */
      draft_id: idSchema.optional(),
      product_id: idSchema.optional(),
      venue_id: idSchema.optional(),
      /** Left out: that of the task, or your own on that network. */
      account_id: idSchema.optional(),
      /** The tagged link in the post. Left out: that of the task. */
      link_id: idSchema.optional(),
      /** The post of ours in whose thread it is a reply. Left out: what the task answers. */
      parent_placement_id: idSchema.optional(),
      /** Whether it names the product or carries its link. Left out: what the text says, and yes without one. */
      is_promotional: z.boolean().optional(),
      /** When it was posted. Left out: now. */
      posted_at: timestampSchema.optional(),
    }),
    output: placementSchema.extend({
      /** The limits that the post went over. Its account, where it has one, is marked with it on `Accounts`. */
      over_pace: z.array(
        z.strictObject({
          limit: z.enum(['account_gap', 'account_day', 'account_week', 'community', 'share']),
          says: z.string(),
        }),
      ),
      /** Tasks of the same account and place that now wait. */
      tasks_held: z.int().nonnegative(),
    }),
  }),

  'placement.verify': operation({
    input: z.strictObject({
      placement_id: idSchema,
      /** What was seen. An agent gives it. A person may simply say that it is there. */
      evidence: evidenceSchema.optional(),
      /** For an agent of the platform: the run that looked. Left out: its own. */
      run_id: idSchema.optional(),
      /**
       * What others wrote under it, as an agent of the platform read it there. Each that is not known yet becomes a reply
       * of the placement, which the Sorter then reads. The words are text from outside.
       */
      replies: z.array(seenReplySchema).max(100).optional(),
    }),
    output: placementSchema,
  }),

  'placement.check': operation({
    input: z.strictObject({ placement_id: idSchema }),
    output: z.strictObject({
      placement_id: idSchema,
      /** It stays as it is until the check has looked. */
      state: placementStateSchema,
      asked_at: timestampSchema,
      last_checked_at: timestampSchema.nullable(),
      next_check_at: timestampSchema.nullable(),
    }),
  }),

  'placement.removal_record': operation({
    input: z.strictObject({
      placement_id: idSchema,
      /** Who took it down, as far as it is known: `the moderators`, `AutoModerator`, `the author`. */
      by_whom: z.string().trim().min(1).max(200).optional(),
      reason: z.string().trim().min(1).max(2000).optional(),
      /** The rule of the place that it was taken down under. */
      rule: z.string().trim().min(1).max(1000).optional(),
    }),
    output: placementSchema.extend({
      /** The one that it left under, which paused itself. */
      standing_approvals_paused: z.array(idSchema),
      /** Tasks of its account that now wait until a person decides, in `account.resume`. */
      tasks_held: z.int().nonnegative(),
    }),
  }),

  'placement.send_retry': operation({
    /** One of the two. */
    input: z.strictObject({
      /** The task that came back with the reason of the provider. */
      task_id: idSchema.optional(),
      approval_id: idSchema.optional(),
    }),
    output: z.strictObject({
      approval_id: idSchema,
      task_id: idSchema.nullable(),
      /** `void`: what is stored is not what was approved. Nothing is sent, and a new approval is asked for. */
      state: z.enum(['sending', 'void']),
      /** It may be sent until then. */
      use_by: timestampSchema.nullable(),
    }),
  }),

  'placement.reply_list': operation({
    input: z.strictObject({
      ...pageFields,
      placement_id: idSchema.optional(),
      product_id: idSchema.optional(),
      kinds: z.array(placementReplyKindSchema).min(1).optional(),
      states: z.array(opportunityStateSchema).min(1).optional(),
    }),
    /** The one seen last is first. */
    output: pageOf(placementReplySchema),
  }),

  /** The rows that `placement.list` answers with the same filter, the newest post first. */
  'placement.export': operation({
    input: z.strictObject({ ...filterFields, format: rowsFormatSchema.default('csv') }),
    output: rowsFileSchema,
  }),
});
