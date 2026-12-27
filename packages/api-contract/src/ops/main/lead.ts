/** `lead` of the main registry: The CRM. Chapter 14 sections 3 and 5, chapter 21 section 10. */
import { z } from 'zod';
import { leadStateSchema } from '../../manifest/machines/lead.ts';
import { mailThreadStateSchema } from '../../manifest/machines/mail_thread.ts';
import { sequenceEnrollmentStateSchema, sequenceStateSchema } from '../../manifest/machines/sequence.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { enrollmentStoppedReasonSchema, heldReasonSchema } from './outreach.ts';
import { replyDetailSchema, replyKindSchema } from './thread.ts';

const count = z.int().min(0);
const namedSchema = z.strictObject({ id: idSchema, name: z.string() });

/** Maintainers and contributors are reached in their project, and never by email. `leads.kind`. */
export const leadKindSchema = z.enum([
  'buyer',
  'partner',
  'editor',
  'creator',
  'reviewer',
  'curator',
  'maintainer',
  'contributor',
]);
export type LeadKind = z.infer<typeof leadKindSchema>;
export const editorTypeSchema = z.enum(['journalist', 'blogger', 'newsletter_writer']);

/** Where a lead comes from: an Outreach run found it, a person added it, or another lead named it. */
export const leadSourceSchema = z.enum(['found', 'person', 'import', 'conversation', 'referred']);
export type LeadSource = z.infer<typeof leadSourceSchema>;

export const conversationStepSchema = z.enum([
  'discovery_held',
  'evaluation',
  'pilot',
  'security_commercial_review',
  'in_conversation',
  'own_use',
  'first_client',
  'active',
]);
export type ConversationStep = z.infer<typeof conversationStepSchema>;
export const leadClosedReasonSchema = z.enum([
  'no_reply',
  'declined',
  'wrong_person',
  'no_decision',
  'does_not_fit',
  'lost',
]);
export const referencePermissionSchema = z.enum(['none', 'named_in_mail', 'logo', 'case_study']);
export const emailCheckSchema = z.enum(['unchecked', 'ok', 'risky', 'bad']);
export const factUseSchema = z.enum(['trait', 'disqualifier', 'signal', 'observation']);
export const factResultSchema = z.enum(['met', 'not_met', 'unknown']);
export const leadEventKindSchema = z.enum([
  'found',
  'qualified',
  'list_reviewed',
  'message_sent',
  'reply_received',
  'stage_changed',
  'outcome_recorded',
  'note',
  'suppressed',
  'unsuppressed',
  'snoozed',
  'woke',
  'closed',
  'reopened',
  'merged',
]);
export const leadOutcomeTypeSchema = z.enum([
  'demo_booked',
  'trial_started',
  'customer',
  'coverage_published',
  'review_published',
  'video_published',
  'listing_placed',
  'sponsorship_booked',
  'partner_active',
]);
export type LeadOutcomeType = z.infer<typeof leadOutcomeTypeSchema>;

/* ------------------------------------------------------------------------------------------ the answers */

/** A public fact, with the page that anybody can open. A quote from the page is under `lead_fact <id>` outside. */
export const leadFactSchema = z.strictObject({
  id: idSchema,
  claim: z.string(),
  source_url: z.string(),
  read_at: timestampSchema,
  has_quote: z.boolean(),
  capture_file_id: idSchema.nullable(),
  used_for: factUseSchema,
  /** The trait, the disqualifier or the signal of the audience that it settles. */
  criterion: z.string().nullable(),
  result: factResultSchema.nullable(),
  /** The page says something else since. It is not used any more. */
  changed_at: timestampSchema.nullable(),
});

/** Where a person stands in the sequence they are in, or were in last. */
export const leadPlaceSchema = z.strictObject({
  sequence: namedSchema.extend({ state: sequenceStateSchema }),
  state: sequenceEnrollmentStateSchema,
  step_sent: count,
  steps: count,
  next_send_at: timestampSchema.nullable(),
  held: z.strictObject({ reason: heldReasonSchema, until: timestampSchema.nullable() }).nullable(),
  stopped_reason: enrollmentStoppedReasonSchema.nullable(),
});

export const leadPersonSchema = z.strictObject({
  id: idSchema,
  lead_id: idSchema,
  name: z.string(),
  role: z.string().nullable(),
  email: z.string().nullable(),
  /** The page where they publish it. Null with an address: nobody recorded it. */
  email_source_url: z.string().nullable(),
  email_read_at: timestampSchema.nullable(),
  email_check: emailCheckSchema,
  timezone: z.string().nullable(),
  language: z.string().nullable(),
  /** The one person of the lead who is written to first. */
  is_primary: z.boolean(),
  /** A person here said that they know them. */
  known_contact: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  last_written_at: timestampSchema.nullable(),
  /** Nobody writes to them again: their address or its domain is on the list. */
  do_not_contact: z.boolean(),
  place: leadPlaceSchema.nullable(),
});
export type LeadPerson = z.infer<typeof leadPersonSchema>;

const leadFields = {
  id: idSchema,
  product_id: idSchema,
  campaign: namedSchema.nullable(),
  audience: namedSchema.nullable(),
  kind: leadKindSchema,
  editor_type: editorTypeSchema.nullable(),
  name: z.string(),
  domain: z.string().nullable(),
  country: z.string().nullable(),
  /** Where it sits, and how many work there. The page that says it, or null where a person here said it. */
  city: z.string().nullable(),
  city_source_url: z.string().nullable(),
  people_count: z.int().positive().nullable(),
  people_count_source_url: z.string().nullable(),
  source: z.strictObject({
    kind: leadSourceSchema,
    url: z.string().nullable(),
    /** The lead that named this one. */
    referred_from: namedSchema.nullable(),
  }),
  stage: leadStateSchema,
  stage_since: timestampSchema,
  conversation_step: conversationStepSchema.nullable(),
  closed: z.strictObject({ reason: leadClosedReasonSchema, note: z.string().nullable() }).nullable(),
  snoozed_until: timestampSchema.nullable(),
  /** Its domain is on the do-not-contact list, or everybody whom we could write to is. */
  do_not_contact: z.boolean(),
  fit: z.strictObject({ score: z.int().min(0).max(100).nullable(), summary: z.string().nullable() }),
  /** The public fact that speaks most for it. */
  why: z
    .strictObject({ id: idSchema, claim: z.string(), source_url: z.string(), read_at: timestampSchema })
    .nullable(),
  /** The person who is written to first. */
  person: z
    .strictObject({
      id: idSchema,
      name: z.string(),
      role: z.string().nullable(),
      has_address: z.boolean(),
      email_check: emailCheckSchema,
    })
    .nullable(),
  owner: actorSchema.nullable(),
  next_step: z.strictObject({ text: z.string(), due: dateSchema.nullable() }).nullable(),
  place: leadPlaceSchema.nullable(),
  last_reply: z
    .strictObject({
      thread_id: idSchema,
      kind: replyKindSchema.nullable(),
      detail: replyDetailSchema.nullable(),
      at: timestampSchema,
    })
    .nullable(),
  /** The last thing that happened. */
  last_touch: z.strictObject({ kind: leadEventKindSchema, at: timestampSchema }).nullable(),
  /** What waits for a person: a reply to read or to answer, or a task about it. */
  waits: z
    .strictObject({
      thread_id: idSchema.nullable(),
      thread_state: mailThreadStateSchema.nullable(),
      draft_id: idSchema.nullable(),
      task_id: idSchema.nullable(),
    })
    .nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
};

export const leadSchema = z.strictObject(leadFields);
export type Lead = z.infer<typeof leadSchema>;

/** One line of what happened. It holds no text of any mail. */
export const leadEventSchema = z.strictObject({
  id: idSchema,
  kind: leadEventKindSchema,
  at: timestampSchema,
  actor_kind: z.enum(['person', 'agent', 'job', 'recipient']),
  by: actorSchema.nullable(),
  from_stage: leadStateSchema.nullable(),
  to_stage: leadStateSchema.nullable(),
  reply_kind: replyKindSchema.nullable(),
  outcome: z.strictObject({ type: leadOutcomeTypeSchema, on: dateSchema.nullable() }).nullable(),
  /** What a person here wrote. It is never sent. */
  note: z.string().nullable(),
  sequence_id: idSchema.nullable(),
  thread_id: idSchema.nullable(),
  task_id: idSchema.nullable(),
  run_id: idSchema.nullable(),
});

export const leadFullSchema = leadSchema.extend({
  added: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  reference_permission: z.strictObject({
    given: referencePermissionSchema,
    at: timestampSchema.nullable(),
  }),
  /** When it came to each stage for the first time. */
  stages: z.array(z.strictObject({ stage: leadStateSchema, at: timestampSchema })),
  /** The one who is written to first stands first. */
  people: z.array(leadPersonSchema),
  /** The newest first. */
  facts: z.array(leadFactSchema),
  /** What the audience asks for and no fact settles. */
  unknown: z.array(z.string()),
  /** The oldest first. Of a long history the last 200. */
  events: z.array(leadEventSchema),
  events_total: count,
  threads: z.array(
    z.strictObject({
      id: idSchema,
      state: mailThreadStateSchema,
      subject: z.string().nullable(),
      person_id: idSchema.nullable(),
      reply_kind: replyKindSchema.nullable(),
      draft_id: idSchema.nullable(),
      messages: count,
      last_message_at: timestampSchema.nullable(),
    }),
  ),
  /** The entries of the do-not-contact list that hold for it. */
  do_not_contact_entries: z.array(
    z.strictObject({
      id: idSchema,
      kind: z.enum(['address', 'domain']),
      value: z.string(),
      at: timestampSchema,
    }),
  ),
  /** A run reads its facts again now. */
  refresh_run_id: idSchema.nullable(),
});
export type LeadFull = z.infer<typeof leadFullSchema>;

/* -------------------------------------------------------------------------------------------- the inputs */

const nameSchema = z.string().trim().min(1).max(300);
const addressSchema = z.string().trim().min(3).max(320);
const pageSchema = z.url({ protocol: /^https?$/ }).max(2000);
const timezoneSchema = z.string().trim().min(1).max(64);
const languageTagSchema = z.string().trim().min(2).max(35);

/** A public fact as it is given: the claim, what the page says, and the page with the day it was read. */
export const leadFactInputSchema = z.strictObject({
  claim: z.string().trim().min(1).max(2000),
  evidence: z.strictObject({
    /** The words of the page. */
    quote: z.string().max(4000).default(''),
    /** What was read, such as `page`. */
    from: z.string().max(200).default('page'),
    source: z.string().trim().min(1).max(2000),
    /** Left out: now. */
    read_at: timestampSchema.optional(),
  }),
  used_for: factUseSchema,
  criterion: z.string().trim().max(500).nullable().default(null),
  result: factResultSchema.nullable().default(null),
  /**
   * A picture of the page, by its file: a capture or an upload. Left out: the page as the run opened it is kept as
   * the capture, where a run read it.
   */
  capture_file_id: idSchema.optional(),
});

const personFields = {
  name: nameSchema,
  role: z.string().trim().max(200).nullable().optional(),
  email: addressSchema.nullable().optional(),
  /** The page where they publish the address. An address needs it, or `known_contact`. */
  email_source_url: pageSchema.nullable().optional(),
  /** You know them. Only a person says so. */
  known_contact: z.boolean().optional(),
  /** Such as `Europe/Oslo`. */
  timezone: timezoneSchema.nullable().optional(),
  language: languageTagSchema.nullable().optional(),
  /** Whom to write to first. Left out: the first person of a lead is. */
  is_primary: z.boolean().optional(),
};
export const leadPersonInputSchema = z.strictObject(personFields);

/** Where a lead sits and how many work there. An agent of the platform names the page that says it. */
const placeAndSizeFields = {
  city: z.string().trim().max(200).nullable().optional(),
  city_source_url: pageSchema.nullable().optional(),
  people_count: z.int().positive().max(10_000_000).nullable().optional(),
  people_count_source_url: pageSchema.nullable().optional(),
};

const newLeadFields = {
  name: nameSchema,
  /** Left out: a buyer, and for a referred lead what the one that named it is. */
  kind: leadKindSchema.optional(),
  editor_type: editorTypeSchema.nullable().optional(),
  /** Its own site. */
  domain: z.string().trim().max(300).nullable().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  ...placeAndSizeFields,
  /** The public page where it was found. */
  source_url: pageSchema.nullable().optional(),
  /** Where it comes from, when that is no page: a talk, a list of a meeting, a chat. */
  source_note: z.string().trim().max(500).optional(),
  people: z.array(leadPersonInputSchema).max(20).default([]),
  facts: z.array(leadFactInputSchema).max(100).default([]),
};
export const newLeadSchema = z.strictObject(newLeadFields);

/** What a lead that was there keeps as it is, though the caller gave something else. `lead.update` changes it. */
export const leadNotTakenSchema = z.enum([
  'name',
  'kind',
  'editor_type',
  'domain',
  'country',
  'city',
  'people_count',
  'source_url',
  'campaign_id',
  'audience_id',
  'owner_member_id',
]);
export type LeadNotTaken = z.output<typeof leadNotTakenSchema>;

const countsOf = <Keys extends string>(keys: readonly Keys[]) =>
  z.strictObject(Object.fromEntries(keys.map((key) => [key, count])) as Record<Keys, typeof count>);

const runSchema = z.strictObject({
  run_id: idSchema,
  /** The same run was asked for before and has not ended. */
  was_running: z.boolean(),
});

const showLead = {
  result: { screen: 'LeadDetail', params: { lead: 'input.lead_id' } },
} as const;

/** What had not left when a lead moved on. */
const stoppedFields = {
  /** People of the lead who get nothing more from the sequences they were in. */
  people_stopped: count,
  messages_cancelled: count,
};
const reasonNoteSchema = z.string().trim().max(2000).default('');

/** How a lead can be reached, as a reading of its pages found it. */
export const leadContactSchema = z.strictObject({
  /** The channel of the project, for a maintainer or a contributor. `form`: a form on their own site. */
  route: z.enum(['email', 'project_channel', 'form', 'none']),
  address: addressSchema.nullable().default(null),
  /** The page that shows the address to anybody. */
  source_url: pageSchema.nullable().default(null),
  /** Where it stands on that page. One from a commit or a guess is refused. */
  shown_as: z.enum(['contact_page', 'profile', 'byline', 'commit', 'guessed']).nullable().default(null),
  /** Whose address it is, as the page names them. A lead is not Qualified by an address of nobody in particular. */
  name: nameSchema.nullable().default(null),
  role: z.string().trim().max(200).nullable().default(null),
});

/** What a lead still lacks to be Qualified. Chapter 14 section 3.3. */
export const leadLacksSchema = z.strictObject({
  /**
   * `trait`: no dated fact says it. `reason`: no public fact speaks for them at all. `address`: nobody has one that
   * may be used. `role`: somebody has, but has no name, or no role that the audience wants.
   */
  what: z.enum(['trait', 'disqualifier', 'reason', 'address', 'role']),
  /** The trait or the disqualifier in the words of the audience, or the roles that it wants. */
  criterion: z.string().nullable(),
});

export default mainContracts('lead', {
  'lead.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: every product. */
      product_id: idSchema.optional(),
      kinds: z.array(leadKindSchema).min(1).optional(),
      /** Left out: all but the closed ones. */
      stages: z.array(leadStateSchema).min(1).optional(),
      owner_member_id: idSchema.optional(),
      /** False: the leads that nobody looks after. */
      has_owner: z.boolean().optional(),
      campaign_id: idSchema.optional(),
      audience_id: idSchema.optional(),
      sequence_id: idSchema.optional(),
      country: z.string().trim().min(1).max(100).optional(),
      sources: z.array(leadSourceSchema).min(1).optional(),
      /** Only what waits for a person. */
      needs_you: z.boolean().optional(),
      snoozed: z.boolean().optional(),
      /** In the name, the domain, or the name of a person. */
      search: z.string().trim().min(1).max(200).optional(),
    }),
    /** What needs a person comes first, then the newest. */
    output: pageOf(leadSchema).extend({
      /** Of the product, or of all of them, whatever else was asked for. */
      counts: z.strictObject({
        all: count,
        needs_you: count,
        snoozed: count,
        by_stage: countsOf(leadStateSchema.options),
        by_kind: countsOf(leadKindSchema.options),
        by_source: countsOf(leadSourceSchema.options),
        countries: z.array(z.strictObject({ country: z.string(), leads: count })),
      }),
    }),
  }),

  'lead.get': operation({
    input: z.strictObject({ lead_id: idSchema }),
    output: leadFullSchema,
    show: showLead,
  }),

  'lead.find': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** Left out: the audience of the campaign, or the only confirmed one of the product. */
      audience_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      /** How many to look for. */
      most: z.int().min(1).max(50).default(20),
    }),
    output: runSchema.extend({ audience_id: idSchema, most: z.int() }),
  }),

  'lead.add': operation({
    input: newLeadSchema.extend({
      product_id: idSchema,
      campaign_id: idSchema.nullable().optional(),
      /** Left out: the audience of the run that found it, or of the campaign. */
      audience_id: idSchema.optional(),
      source: leadSourceSchema.default('person'),
      referred_from_lead_id: idSchema.optional(),
      owner_member_id: idSchema.optional(),
      /** The run that found it. */
      run_id: idSchema.optional(),
    }),
    output: z.strictObject({
      lead: leadSchema,
      /** The product has it already, under the same domain or, without one, the same name. */
      was_there: z.boolean(),
      /** Of a lead that was there: it takes what it did not say yet, with new people and facts, and keeps the rest. */
      not_taken: z.array(leadNotTakenSchema),
    }),
    show: { result: { screen: 'LeadDetail', params: { lead: 'data.lead.id' } } },
  }),

  'lead.import': operation({
    input: z.strictObject({
      product_id: idSchema,
      campaign_id: idSchema.optional(),
      audience_id: idSchema.optional(),
      leads: z.array(newLeadSchema).min(1).max(50),
    }),
    output: z.strictObject({
      added: z.array(namedSchema),
      /** The product had these. Each took what it did not say yet. */
      were_there: z.array(namedSchema.extend({ not_taken: z.array(leadNotTakenSchema) })),
      /** A row that was not taken, by its place in the list from 0, and why. */
      not_added: z.array(z.strictObject({ row: count, name: z.string(), why: z.string() })),
      /** People who came in with an address and no page for it. They cannot be written to until one is recorded. */
      without_source: z.array(z.strictObject({ lead_id: idSchema, person_id: idSchema, name: z.string() })),
    }),
  }),

  'lead.update': operation({
    /** A field that is left out stays as it is. Null empties it. */
    input: z.strictObject({
      lead_id: idSchema,
      name: nameSchema.optional(),
      kind: leadKindSchema.optional(),
      editor_type: editorTypeSchema.nullable().optional(),
      domain: z.string().trim().max(300).nullable().optional(),
      country: z.string().trim().max(100).nullable().optional(),
      ...placeAndSizeFields,
      campaign_id: idSchema.nullable().optional(),
      audience_id: idSchema.nullable().optional(),
      source_url: pageSchema.optional(),
      owner_member_id: idSchema.nullable().optional(),
      next_step: z.string().trim().min(1).max(500).nullable().optional(),
      next_step_due: dateSchema.nullable().optional(),
      /** What they allowed us to say of them. */
      reference_permission: referencePermissionSchema.optional(),
    }),
    output: leadSchema,
    show: showLead,
  }),

  'lead.refresh': operation({
    input: z.strictObject({ lead_id: idSchema }),
    output: runSchema.extend({ lead_id: idSchema, facts: count }),
    show: showLead,
  }),

  'lead.person_add': operation({
    input: leadPersonInputSchema.extend({ lead_id: idSchema }),
    output: leadPersonSchema,
    show: showLead,
  }),

  'lead.person_update': operation({
    /** A field that is left out stays as it is. A new address needs its page, or `known_contact`. */
    input: leadPersonInputSchema.extend({ person_id: idSchema, name: nameSchema.optional() }),
    output: leadPersonSchema,
    show: { result: { screen: 'LeadDetail', params: { lead: 'data.lead_id' } } },
  }),

  'lead.person_remove': operation({
    input: z.strictObject({ person_id: idSchema, reason: z.string().trim().max(500).optional() }),
    output: z.strictObject({
      person_id: idSchema,
      lead_id: idSchema,
      /** The sequence that they were taken out of. */
      sequence_id: idSchema.nullable(),
      messages_cancelled: count,
      /** Single notes to them that waited for a yes, or had one and had not left. */
      notes_withdrawn: count,
      /** Who is written to first now. */
      primary_person_id: idSchema.nullable(),
    }),
    show: { result: { screen: 'LeadDetail', params: { lead: 'data.lead_id' } } },
  }),

  'lead.fact_remove': operation({
    input: z.strictObject({ fact_id: idSchema, reason: z.string().trim().max(500).optional() }),
    output: z.strictObject({
      fact_id: idSchema,
      lead_id: idSchema,
      /** Emails that had not left and rest on it. None of them leaves as it is. */
      messages_held: count,
      /** Sequences that were running or paused, or waited for a yes. They are in Draft again and need a new one. */
      sequences_returned: z.array(idSchema),
      /** Drafts to this lead that state it. They have to be written or checked again. */
      drafts_stale: z.array(idSchema),
    }),
    show: { result: { screen: 'LeadDetail', params: { lead: 'data.lead_id' } } },
  }),

  'lead.note_add': operation({
    /** For the people here and as background for a draft. It is never sent to anybody. */
    input: z.strictObject({ lead_id: idSchema, note: z.string().trim().min(1).max(10_000) }),
    output: z.strictObject({ lead_id: idSchema, event: leadEventSchema }),
    show: showLead,
  }),

  'lead.qualify': operation({
    input: z.strictObject({
      lead_id: idSchema,
      /** Left out: as it is. It changes only while the lead is Found. */
      kind: leadKindSchema.optional(),
      /** The public reason to write to them. */
      fit_summary: z.string().trim().max(2000).optional(),
      /** What was read just now. The facts that are there already count too. */
      facts: z.array(leadFactInputSchema).max(100).default([]),
      contact: leadContactSchema.optional(),
      /** What a page says of its place and its size. What a person here said of them stays. */
      ...placeAndSizeFields,
      /** The run that read it. After one that read the lead again, a fact that it did not bring back is marked as changed. */
      run_id: idSchema.optional(),
    }),
    output: z.strictObject({
      lead: leadSchema,
      /** False: the facts were kept, and something is missing. A lead past Found is read again and does not move. */
      qualified: z.boolean(),
      lacks: z.array(leadLacksSchema),
      facts: z.strictObject({ added: count, renewed: count, changed: count }),
    }),
    show: showLead,
  }),

  /**
   * An agent of the platform closes nobody with whom something has begun because they "do not fit": from In sequence on
   * its call keeps the stage and leaves the reason as a note for a person.
   */
  'lead.close': operation({
    input: z.strictObject({ lead_id: idSchema, reason: leadClosedReasonSchema, note: reasonNoteSchema }),
    output: z.strictObject({ lead: leadSchema, ...stoppedFields, threads_closed: count }),
    show: showLead,
  }),

  'lead.reopen': operation({
    input: z.strictObject({ lead_id: idSchema, note: reasonNoteSchema }),
    output: leadSchema,
    show: showLead,
  }),

  'lead.snooze': operation({
    input: z.strictObject({
      lead_id: idSchema,
      /** The day it comes back. Left out: in 90 days. */
      until: dateSchema.optional(),
      note: reasonNoteSchema,
    }),
    /** Whoever sleeps gets nothing more: what had not left is cancelled. */
    output: leadSchema.extend(stoppedFields),
    show: showLead,
  }),

  'lead.stage_set': operation({
    input: z.strictObject({
      lead_id: idSchema,
      stage: leadStateSchema,
      /** Only for In conversation. Left out: as it is. A buyer and a partner have steps of their own. */
      conversation_step: conversationStepSchema.nullable().optional(),
      /** Needed for Closed. */
      closed_reason: leadClosedReasonSchema.optional(),
      note: reasonNoteSchema,
    }),
    output: z.strictObject({ lead: leadSchema, ...stoppedFields }),
    show: showLead,
  }),

  'lead.outcome_record': operation({
    input: z.strictObject({
      lead_id: idSchema,
      type: leadOutcomeTypeSchema,
      /** The day it happened. Left out: today. */
      on: dateSchema.optional(),
      note: reasonNoteSchema,
      /** What a customer allowed us to say of them. */
      reference_permission: referencePermissionSchema.optional(),
    }),
    output: z.strictObject({
      lead: leadSchema,
      event: leadEventSchema,
      /** The outcome that the campaign works for, which makes the lead Won. */
      is_goal: z.boolean(),
      /** The same outcome of the same day was there already. */
      was_there: z.boolean(),
    }),
    show: showLead,
  }),

  'lead.merge': operation({
    input: z.strictObject({
      /** The record that stays. What it does not say is taken from the other one. */
      lead_id: idSchema,
      /** The record that goes. Its people, facts, threads and history go over. */
      other_lead_id: idSchema,
    }),
    output: z.strictObject({
      lead: leadSchema,
      merged_lead_id: idSchema,
      moved: z.strictObject({ people: count, facts: count, threads: count, events: count }),
      /** People who were in both records, and are one person now. */
      people_joined: count,
      /** What ended because the two together are past any sequence: they replied, are closed or may not be written to. */
      ...stoppedFields,
    }),
    show: showLead,
  }),

  'lead.delete': operation({
    input: z.strictObject({ lead_id: idSchema, reason: z.string().trim().max(500).optional() }),
    output: z.strictObject({
      lead_id: idSchema,
      name: z.string(),
      people: count,
      threads: count,
      ...stoppedFields,
      /** Entries of the do-not-contact list that go on to hold for it. */
      do_not_contact_kept: count,
    }),
    show: { result: { screen: 'Leads', params: {} } },
  }),
});
