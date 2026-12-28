import { people } from '@superseo/api/testing';
import {
  buildHandoff,
  buildRecording,
  buildVaultEntry,
} from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildDraft } from '@superseo/testing/builders/draft';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { conforms } from '../../conforms.ts';
import {
  type BrowserApp,
  buildCloudProfile,
  buildOpenWeb,
  buildSignedIn,
  cloudKey,
  createBrowserApp,
  org_id,
  page,
  picture,
  sealedBy,
  seen,
  site,
} from './browser/world.ts';

let app: BrowserApp;
beforeAll(async () => {
  app = await createBrowserApp({ fake: ['connectors'] });
});
afterAll(() => app.close());
beforeEach(() => {
  app.fakes.connectors.answer(() => ({
    results: [
      { url: `https://${site}/thread/1`, title: 'Which editor?', extract: 'Looking for a fast one.' },
    ],
  }));
  app.fakes.browser.answer(({ command }) => {
    if (command === 'read') return seen;
    if (command === 'frame') return picture;
    return { outcome: 'done', url: `https://${site}/listing/7`, step: 5 };
  });
});

const running = async () => ({ session_id: (await buildOpenWeb(app)).session.id });

/** A text that a person approved once, written on a page with no sign-in. */
async function approvedWrite() {
  const { session, product, venue } = await buildOpenWeb(app);
  const { version } = await buildDraft(app.build, { org_id, product_id: product.id, venue_id: venue.id });
  await buildApproval(app.build, {
    org_id,
    product_id: product.id,
    draft_version_id: version.id,
    state: 'used',
    used_at: app.clock.now(),
    use_by: new Date(app.clock.now().getTime() + 86_400_000),
    decided_by: people.dana.membershipId,
    decided_at: app.clock.now(),
    decided_channel: 'app',
    decided_session_id: org_id,
  });
  return {
    session_id: session.id,
    address: page,
    fields: [{ name: 'Description', value: version.body ?? '' }],
    control: 'Submit',
    draft_version_id: version.id,
  };
}

async function openHandoff(values = {}) {
  const { session } = await buildOpenWeb(app, { state: 'handoff' });
  return (await buildHandoff(app.build, { org_id, session_id: session.id, ...values })).id;
}

async function recorded() {
  const { session } = await buildOpenWeb(app, { state: 'finished' });
  const row = await buildRecording(app.build, { org_id, session_id: session.id, state: 'stored' });
  return { recording_id: row.id };
}
const accountId = async () => (await buildSignedIn(app)).account.id;
const profile = async () => buildCloudProfile(app, await accountId());
const entry = async () => buildVaultEntry(app.build, { org_id, account_id: await accountId() });

conforms('main', 'browser', () => app, {
  'browser.session_list': () => ({}),
  'browser.session_get': running,
  'browser.session_open': async () => ({ task_id: (await buildOpenWeb(app)).task.id }),
  'browser.session_close': running,
  'browser.search': () => ({ query: 'fast text editor' }),
  'browser.fetch': () => ({ url: 'https://pad.example/' }),
  'browser.read': running,
  'browser.act': approvedWrite,
  'browser.handoff_open': async () => ({ ...(await running()), reason: 'captcha' as const }),
  'browser.handoff_list': async () => {
    await openHandoff();
    return {};
  },
  'browser.handoff_assign': async () => ({
    handoff_id: await openHandoff(),
    membership_id: people.dana.membershipId,
  }),
  'browser.handoff_take': async () => ({ handoff_id: await openHandoff() }),
  'browser.handoff_return': async () => ({
    // Lin calls it, as the member of the sample, and only the one who took it hands it back.
    handoff_id: await openHandoff({
      state: 'taken',
      taken_by: people.lin.membershipId,
      taken_at: app.clock.now(),
    }),
  }),
  'browser.frame_get': running,
  'browser.recording_list': async () => {
    await recorded();
    return {};
  },
  'browser.recording_get': recorded,
  'browser.recording_delete': recorded,
  'browser.vault_list': async () => {
    await entry();
    return {};
  },
  'browser.vault_set': async () => {
    const what = { account_id: await accountId(), kind: 'password' as const, origin: `https://${site}` };
    return {
      ...what,
      label: 'The forum',
      at: { place: 'cloud' as const },
      sealed: await sealedBy(cloudKey, what),
    };
  },
  'browser.vault_remove': async () => ({ vault_entry_id: (await entry()).id }),
  'browser.profile_list': async () => {
    await profile();
    return {};
  },
  'browser.profile_reset': async () => ({ profile_id: (await profile()).id }),
});
