/**
 * `approval` of the main registry: Requests for a yes, and what left under a standing approval. Chapter 21
 * section 8, chapter 24 section 7 and chapter 28 section 2.
 */
import { z } from 'zod';
import { guardrailCheckSchema, textTierSchema } from '../../manifest/guardrails.ts';
import {
  approvalKinds,
  approvalRequestStateSchema,
  approvalSecondReader,
  approvalWaitsBecause,
} from '../../manifest/machines/approval_request.ts';
import { standingKindSchema } from '../../manifest/standing-kinds.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { draftCheckSchema } from './draft.ts';
import { languageSchema, placeRefSchema } from './task.ts';

const count = z.int().min(0);
const namedSchema = z.strictObject({ id: idSchema, name: z.string() });
export const approvalKindSchema = z.enum(approvalKinds.map(({ key }) => key));
export const approvalWaitSchema = z.enum(approvalWaitsBecause.map(({ key }) => key));
/** The routes on which an item can be approved. What is by hand has no approval. */
export const releaseRouteSchema = z.enum(['api', 'browser', 'pull_request']);
export const approverRuleSchema = z.enum(['any_member', 'admins', 'account_owner']);

/** A standing approval, as an item names it. */
export const standingRefSchema = z.strictObject({
  id: idSchema,
  kind: standingKindSchema,
  /** Its scope, made from the stored row and never from the words of who proposed it. */
  sentence: z.string(),
});

/**
 * The open notice about a record that asks a person for something. `notification.snooze` takes its id to leave
 * it until a day. One that is left until a day is open too.
 */
export const openNoticeSchema = z.strictObject({
  notification_id: idSchema,
  event: z.string(),
  urgency: z.enum(['stop', 'needs_you']),
});

/** What a second reader said of the exact text. */
export const secondReadingSchema = z.strictObject({
  said: z.enum(approvalSecondReader),
  reason: z.string().nullable(),
  /** The words of the text that it points at. */
  words: z.array(z.string()),
});

/** Where the caller stands with the approver rule. */
export const mayApproveSchema = z.strictObject({
  /** False for every agent: no agent gives a yes. */
  allowed: z.boolean(),
  /** Why not. Null where it is allowed. */
  why: z.string().nullable(),
});

/** What an item became in its place, wherever a row of `approvals` is shown. */
export const placementOfApprovalSchema = z.strictObject({
  id: idSchema,
  state: z.string(),
  url: z.string(),
  posted_at: timestampSchema,
  seen_live_at: timestampSchema.nullable(),
  last_checked_at: timestampSchema.nullable(),
  removed: z
    .strictObject({ at: timestampSchema, by_whom: z.string().nullable(), reason: z.string().nullable() })
    .nullable(),
});

const approvalFields = {
  id: idSchema,
  kind: approvalKindSchema,
  state: approvalRequestStateSchema,
  /** The operation that runs once it is approved. */
  operation: z.string(),
  title: z.string(),
  product_id: idSchema.nullable(),
  product: namedSchema.nullable(),
  campaign_id: idSchema.nullable(),
  campaign: namedSchema.nullable(),
  task_id: idSchema.nullable(),
  draft_id: idSchema.nullable(),
  draft_version_id: idSchema.nullable(),
  draft_version: z.int().nullable(),
  /** A newer version of its draft. The request stays bound to its own. */
  newer_version: z.strictObject({ id: idSchema, version: z.int() }).nullable(),
  /** The record it is about when that is no draft, such as a sequence. */
  record: z.strictObject({ kind: z.string(), id: idSchema }).nullable(),
  /** The kind of standing approval that could cover it. Null: none ever does. */
  standing_kind: standingKindSchema.nullable(),
  text_kind: z.string().nullable(),
  language: z.string().nullable(),
  route: releaseRouteSchema.nullable(),
  venue_id: idSchema.nullable(),
  place: placeRefSchema.nullable(),
  text_tier: textTierSchema.nullable(),
  account_id: idSchema.nullable(),
  account: z.strictObject({ id: idSchema, handle: z.string(), label: z.string() }).nullable(),
  mailbox_id: idSchema.nullable(),
  mailbox: z.strictObject({ id: idSchema, address: z.string() }).nullable(),
  /** Who wrote the text: a person, a person's coding agent, or the platform's own. */
  author_kind: z.enum(['person', 'person_agent', 'platform_agent']).nullable(),
  author: actorSchema.nullable(),
  /** The SHA-256 of the payload. `approval.give` takes it, or its first 12 characters. */
  payload_hash: z.string(),
  /** Its first 12 characters in groups of four, as every screen shows it. */
  fingerprint: z.string(),
  /** How the text begins, and how long it is. Null: the item is no single text. */
  text: z.strictObject({ start: z.string(), length: count }).nullable(),
  sends: z.strictObject({ total: count, done: count }),
  asked: z.strictObject({
    kind: z.enum(['person', 'person_agent', 'platform_agent', 'job']),
    by: actorSchema.nullable(),
    run_id: idSchema.nullable(),
    at: timestampSchema,
    /** The asker's own words. A page shows them apart from the payload. */
    note: z.string().nullable(),
  }),
  /** Why it waited for a person, and did not leave by itself. Null for what left under a standing approval. */
  waits: z
    .strictObject({
      because: approvalWaitSchema,
      says: z.string(),
      check: guardrailCheckSchema.nullable(),
      breakpoint: z.string().nullable(),
      /** The standing approval whose scope it is inside, and which held it back. */
      held_under: standingRefSchema.nullable(),
    })
    .nullable(),
  /** Null: it was not asked. */
  second_reader: secondReadingSchema.nullable(),
  /** The one it left under. */
  standing_approval: standingRefSchema.nullable(),
  /** A proposed one that would cover it once a person gives it. */
  proposed_standing: standingRefSchema.nullable(),
  /** Null: the item is no draft. */
  checks: z.strictObject({ passed: count, of: count }).nullable(),
  /** Null: it does not wait, or the caller works for nobody. */
  may_approve: mayApproveSchema.nullable(),
  expires_at: timestampSchema.nullable(),
  leaves_at: timestampSchema.nullable(),
  use_by: timestampSchema.nullable(),
  decided: z
    .strictObject({
      by: actorSchema.nullable(),
      at: timestampSchema,
      channel: z.enum(['app', 'phone', 'approval_page']),
      note: z.string().nullable(),
    })
    .nullable(),
  /** The note it was sent back with, for the agent that asked. */
  decision_note: z.string().nullable(),
  used_at: timestampSchema.nullable(),
  /** The place or the provider did not take it. */
  refused: z.strictObject({ at: timestampSchema, reason: z.string().nullable() }).nullable(),
  cancelled: z
    .strictObject({
      at: timestampSchema,
      by: actorSchema.nullable(),
      reason: z.string(),
      replaced_by_id: idSchema.nullable(),
    })
    .nullable(),
  /** The sender found something else than what was approved, and sent nothing. */
  voided: z
    .strictObject({ at: timestampSchema, detail: z.record(z.string(), z.unknown()).nullable() })
    .nullable(),
  expired_at: timestampSchema.nullable(),
  /** Null: it has not left, it is not recorded yet, or it was an email. */
  placement: placementOfApprovalSchema.nullable(),
  /** A person left its notice until then. It goes on waiting. */
  left_until: z.strictObject({ until: timestampSchema, by: actorSchema.nullable() }).nullable(),
  /**
   * The open notice about it that asks a person for something. `notification.snooze` takes its id to leave it
   * until a day. One that is left until a day is open too. Null: none.
   */
  notice: openNoticeSchema.nullable(),
  created_at: timestampSchema,
};

/** An approval row in a list. */
export const approvalSchema = z.strictObject(approvalFields);

/** What `approval.request` puts into the payload: 24 section 7. The person reads it, and the sender keeps to it. */
export const releasePayloadSchema = z.strictObject({
  action: z.enum([
    'post',
    'reply',
    'review_reply',
    'listing_change',
    'directory_form',
    'pull_request',
    'store_event',
    'featuring_nomination',
    'custom_page',
  ]),
  draft_version_id: idSchema,
  venue: z.strictObject({ id: idSchema, network: z.string(), community: z.string().nullable() }),
  account: z.strictObject({ id: idSchema, handle: z.string() }).nullable(),
  route: releaseRouteSchema,
  /** The address of what it answers. */
  answers_url: z.string().nullable(),
  /** The record that the text is for, such as the review of a store. */
  record: z.strictObject({ kind: z.string(), id: idSchema }).nullable(),
  language: z.string().nullable(),
  title: z.string(),
  text: z.string().nullable(),
  fields: z.record(z.string(), z.unknown()).nullable(),
  change_set: z.array(z.unknown()).nullable(),
  /** The one tagged link that it carries. */
  link: z.strictObject({ id: idSchema, url: z.string() }).nullable(),
  /** In the order in which they are attached. */
  images: z.array(z.strictObject({ asset_id: idSchema, file_id: idSchema })),
  /** Not before this moment. Null: once it is approved. */
  send_at: timestampSchema.nullable(),
  /** Optional deadline after which the store window closes (e.g. Google Play 7-day review reply window). */
  not_after: timestampSchema.nullable().optional(),
  /** Existing store reply text when replacing a Google Play review reply. */
  store_reply_text: z.string().nullable().optional(),
});

export default mainContracts('approval', {
  'approval.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: every state. */
      states: z.array(approvalRequestStateSchema).min(1).optional(),
      kinds: z.array(approvalKindSchema).min(1).optional(),
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      venue_id: idSchema.optional(),
      account_id: idSchema.optional(),
      mailbox_id: idSchema.optional(),
      task_id: idSchema.optional(),
      draft_id: idSchema.optional(),
      run_id: idSchema.optional(),
      /** What left under this standing approval. */
      standing_approval_id: idSchema.optional(),
      /** Only what a person decided at this moment or after it. */
      decided_after: timestampSchema.optional(),
    }),
    output: pageOf(approvalSchema).extend({
      /** Of the product that was asked for, or of all of them. Null on every page after the first. */
      summary: z
        .strictObject({
          /** The first day of the 28 that everything but `waiting` counts. */
          since: dateSchema,
          waiting: count,
          approved: count,
          sent_back: count,
          /** With what was withdrawn, and what the sender refused to send. */
          expired: count,
          standing: z.strictObject({ active: count, paused: count, proposed: count }),
          /** What waits, by product. */
          products: z.array(z.strictObject({ product_id: idSchema, name: z.string(), waiting: count })),
          asked: count,
          decided_by_channel: z.strictObject({ app: count, phone: count, approval_page: count }),
          /** From the request to the decision. Null: none was decided. */
          minutes_to_decide: count.nullable(),
          left_under_standing: count,
          /** The earliest moment at which a waiting request expires. */
          first_expires_at: timestampSchema.nullable(),
        })
        .nullable(),
      /** Who may approve today. The rule is set in Settings. */
      approver: z.strictObject({ rule: approverRuleSchema, members: z.array(actorSchema) }),
    }),
  }),
  'approval.get': operation({
    input: z.strictObject({ approval_id: idSchema }),
    output: z.strictObject({
      ...approvalFields,
      /** Exactly what would go out, or went out. The fingerprint is of this and nothing else. */
      payload: z.record(z.string(), z.unknown()),
      /** The eight checks of its version as they stand now. Empty: the item is no draft. */
      check_results: z.array(draftCheckSchema),
      /** Its place among what waits, in the order of `approval.list`. Null: it does not wait. */
      position: z.strictObject({ number: z.int(), of: z.int() }).nullable(),
      /** What happens after a yes. Null: it was decided. */
      after_yes: z
        .strictObject({
          /** When it would leave if it were approved now. */
          leaves_at: timestampSchema,
          /** A pause that is on would hold it after the yes. */
          paused: z.string().nullable(),
          says: z.string(),
        })
        .nullable(),
      /** What happens when nobody answers. Never a yes. */
      if_nobody: z.strictObject({ at: timestampSchema, says: z.string() }).nullable(),
      /** What the caller that asked was told. */
      answer: z.strictObject({
        status: z.enum(['pending_approval', 'released']),
        released_under: idSchema.nullable(),
      }),
      approver: z.strictObject({ rule: approverRuleSchema, members: z.array(actorSchema) }),
    }),
  }),
  'approval.request': operation({
    input: z.strictObject({
      /** The newest version of a draft, to the character. */
      draft_version_id: idSchema,
      /** Its draft, where the caller wants to be sure of it. */
      draft_id: idSchema.optional(),
      /** The place of the draft, or for a listing text another directory that it is sent to. */
      venue_id: idSchema.optional(),
      /** The account that the draft names. Null: none, as for a form that needs no sign-in. */
      account_id: idSchema.nullable().optional(),
      /** The route of the draft, or else that of its place. */
      route: releaseRouteSchema.nullable().optional(),
      /** Not before this moment. Left out: when its task is due. */
      send_at: timestampSchema.optional(),
      /** The caller asks because a check flagged it. Refused where no check did. */
      waits_because: z.literal('check').optional(),
      /** Why it is asked, for the person who reads it. */
      note: z.string().trim().max(1000).optional(),
    }),
    /** Once it was approved, or released under a standing approval. */
    output: z.strictObject({
      approval_id: idSchema,
      draft_id: idSchema,
      draft_version_id: idSchema,
      venue_id: idSchema,
      account_id: idSchema.nullable(),
      route: releaseRouteSchema,
      language: languageSchema.nullable(),
      leaves_at: timestampSchema,
    }),
    show: { result: { screen: 'ApprovalDetail', params: { approval: 'data.approval_id' } } },
  }),
  'approval.cancel': operation({
    input: z.strictObject({ approval_id: idSchema, reason: typedReasonSchema.optional() }),
    output: approvalSchema,
    show: { result: { screen: 'ApprovalDetail', params: { approval: 'data.id' } } },
  }),
  'approval.give': operation({
    input: z.strictObject({
      approval_id: idSchema,
      /** What the page showed: the hash of the payload, or its first 12 characters. */
      fingerprint: z.string().trim().min(12).max(80),
      /** Optional person IDs kept ticked when the new_person breakpoint applies. Unticked people are removed. */
      selected_person_ids: z.array(idSchema).optional(),
    }),
    output: z.strictObject({
      approval: approvalSchema,
      /** What starts now. */
      starts: z.strictObject({
        /** The operation that ran with the yes. */
        operation: z.string(),
        /** When it leaves. Null: nothing leaves later, the call was made at once. */
        leaves_at: timestampSchema.nullable(),
        /** A pause that is on. The item waits until it is over. */
        paused: z.string().nullable(),
        says: z.string(),
      }),
    }),
    show: { result: { screen: 'ApprovalDetail', params: { approval: 'data.approval.id' } } },
  }),
  'approval.send_back': operation({
    /** The note goes to the one who asked: what has to change. */
    input: z.strictObject({ approval_id: idSchema, note: typedReasonSchema }),
    output: approvalSchema,
    show: { result: { screen: 'ApprovalDetail', params: { approval: 'data.id' } } },
  }),
});
