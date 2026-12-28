import { org, type TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {
    mailboxes: org({
      adminRead: 'all',
      sample: (w) => ({
        org_id: w.orgId,
        owner_member_id: w.membershipId,
        address: `${w.id('email')}@people.example`,
        domain: `${w.id('email')}@people.example`,
        connection_id: w.id('connection'),
      }),
    }),
    mail_health: org({
      adminRead: 'all',
      sample: (w) => ({ org_id: w.orgId, mailbox_id: w.id('mailbox'), day: '2027-01-12' }),
    }),
    leads: org({
      sample: (w) => ({
        org_id: w.orgId,
        product_id: w.id('product'),
        kind: 'buyer',
        name: 'Sample',
        source: 'run',
      }),
    }),
    lead_people: org({ walled: true, sample: (w) => ({ org_id: w.orgId, lead_id: w.id('lead') }) }),
    lead_facts: org({
      sample: (w) => ({
        org_id: w.orgId,
        lead_id: w.id('lead'),
        claim: 'Sample',
        source_url: 'https://sample.example/page',
        read_at: w.at,
        used_for: 'trait',
      }),
    }),
    sequences: org({
      sample: (w) => ({
        org_id: w.orgId,
        name: 'Sample',
        product_id: w.id('product'),
        lead_kind: 'buyer',
        cap_per_day: 1,
      }),
    }),
    sequence_steps: org({ sample: (w) => ({ org_id: w.orgId, sequence_id: w.id('sequence'), position: 1 }) }),
    mail_threads: org({
      walled: true,
      sample: (w) => ({
        org_id: w.orgId,
        mailbox_id: w.id('mailbox'),
        lead_id: w.id('lead'),
        gmail_thread_id: w.id('gmail-thread-id'),
      }),
    }),
    sequence_enrollments: org({
      sample: (w) => ({
        org_id: w.orgId,
        sequence_id: w.id('sequence'),
        lead_id: w.id('lead'),
        lead_person_id: w.id('lead-person'),
        address_hash: Buffer.from(w.id('address').replaceAll('-', '')),
      }),
    }),
    opt_out_tokens: org({
      sample: (w) => ({
        org_id: w.orgId,
        token_hash: Buffer.from(w.id('token-hash').replaceAll('-', '')),
        address: `${w.id('email')}@people.example`,
        mailbox_id: w.id('mailbox'),
      }),
    }),
    sequence_messages: org({
      walled: true,
      sample: (w) => ({
        org_id: w.orgId,
        sequence_id: w.id('sequence'),
        enrollment_id: w.id('enrollment'),
        step_id: w.id('step'),
        position: 1,
      }),
    }),
    mail_messages: org({
      walled: true,
      sample: (w) => ({
        org_id: w.orgId,
        thread_id: w.id('thread'),
        gmail_message_id: w.id('gmail-message-id'),
        direction: 'inbound',
        happened_at: w.at,
      }),
    }),
    lead_events: org({
      sample: (w) => ({ org_id: w.orgId, lead_id: w.id('lead'), kind: 'found', actor_kind: 'person' }),
    }),
    suppression: org({
      sample: (w) => ({
        org_id: w.orgId,
        kind: 'address',
        value: `${w.id('email')}@people.example`,
        source: 'opt_out_link',
      }),
    }),
  },
  functions: {
    'app.opt_out_by_token(bytea)': ['superseo_api', 'superseo_system'],
  },
} satisfies TenancyPart;
