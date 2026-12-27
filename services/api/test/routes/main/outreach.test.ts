import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll } from 'vitest';
import { conforms } from '../../conforms.ts';
import {
  complete,
  mailbox,
  mailVenue,
  noteDraft,
  person,
  sequence,
  started,
  studio,
  withOptOutHost,
} from './outreach/world.ts';

let app: TestApp;
let pad: string;
let email: string;
beforeAll(async () => {
  app = await createTestApp();
  withOptOutHost(app);
  pad = (await buildProduct(app.build, { org_id: codonic.id, key: 'pad' })).id;
  email = (await mailVenue(app)).id;
});
afterAll(() => app.close());

conforms('main', 'outreach', () => app, {
  'outreach.mailbox_list': () => ({}),
  'outreach.mailbox_get': async (app) => ({ mailbox_id: (await mailbox(app)).id }),
  'outreach.mailbox_check': async (app) => ({ mailbox_id: (await mailbox(app)).id }),
  'outreach.mailbox_update': async (app) => ({
    mailbox_id: (await mailbox(app)).id,
    sender_name: 'Dana Reyes',
  }),
  'outreach.mailbox_pause': async (app) => ({ mailbox_id: (await mailbox(app)).id, reason: 'A break' }),
  'outreach.mailbox_resume': async (app) => ({
    mailbox_id: (
      await mailbox(app, {
        state: 'paused',
        state_before: 'sending',
        paused_at: app.clock.now(),
        paused_by: people.dana.membershipId,
      })
    ).id,
  }),
  'outreach.sequence_list': () => ({}),
  'outreach.sequence_get': async (app) => ({ sequence_id: (await sequence(app, pad)).id }),
  'outreach.sequence_create': () => ({ product_id: pad, lead_kind: 'buyer', name: 'Studios' }),
  'outreach.sequence_update': async (app) => ({
    sequence_id: (await sequence(app, pad)).id,
    name: 'Studios in Europe',
  }),
  'outreach.sequence_enroll': async (app) => {
    const { lead, fact } = await studio(app, pad);
    return {
      sequence_id: (await sequence(app, pad)).id,
      lead_id: lead.id,
      personal_line: 'The ferry timetable you built is a lovely detail.',
      lead_fact_id: fact.id,
    };
  },
  'outreach.sequence_remove': async (app) => {
    const of = await sequence(app, pad);
    return { sequence_id: of.id, person_id: (await person(app, pad, of)).person.id };
  },
  'outreach.sequence_preview': async (app) => ({ sequence_id: (await complete(app, pad)).id }),
  'outreach.sequence_start': async (app) => ({ sequence_id: (await complete(app, pad)).id }),
  'outreach.sequence_pause': async (app) => ({
    sequence_id: (await sequence(app, pad, { state: 'running', mailbox_id: (await mailbox(app)).id })).id,
  }),
  'outreach.sequence_resume': async (app) => {
    const { id } = await started(app, pad);
    await app.as.member.ok('outreach.sequence_pause', { sequence_id: id });
    return { sequence_id: id };
  },
  'outreach.sequence_stop': async (app) => ({
    sequence_id: (await sequence(app, pad, { state: 'running', mailbox_id: (await mailbox(app)).id })).id,
  }),
  'outreach.sequence_delete': async (app) => ({ sequence_id: (await sequence(app, pad)).id }),
  'outreach.note_send': async (app) => ({
    draft_version_id: (await noteDraft(app, pad, email)).version.id,
  }),
});
