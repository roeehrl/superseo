import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/google_search_status/index.ts';

const address = 'https://status.search.google.com/incidents.json';

/** Entries of the public file as it was served, among them one for another product than Ranking. */
const incidents = [
  {
    id: 'fU879N8NogSGvAqh2dqp',
    number: '17963337876287681655',
    begin: '2026-12-16T18:00:00+00:00',
    created: '2026-12-16T22:51:05+00:00',
    modified: '2026-12-16T22:51:06+00:00',
    external_desc: 'January 2027 core update',
    updates: [
      {
        created: '2026-12-16T22:51:05+00:00',
        modified: '2026-12-16T22:51:06+00:00',
        when: '2026-12-16T22:51:05+00:00',
        text: 'Preannounced the January 2027 core update, which focuses on improving how our systems evaluate content, including freshness, especially when people ask longer, more complex questions. This core update applies to all locations and languages where Google Search is available, and our guidance about general core updates <https://developers.google.com/search/docs/appearance/core-updates> applies. This update is scheduled to be released in January 2027.',
        status: 'SERVICE_INFORMATION',
      },
    ],
    most_recent_update: {
      created: '2026-12-16T22:51:05+00:00',
      modified: '2026-12-16T22:51:06+00:00',
      when: '2026-12-16T22:51:05+00:00',
      text: 'Preannounced the January 2027 core update, which focuses on improving how our systems evaluate content, including freshness, especially when people ask longer, more complex questions. This core update applies to all locations and languages where Google Search is available, and our guidance about general core updates <https://developers.google.com/search/docs/appearance/core-updates> applies. This update is scheduled to be released in January 2027.',
      status: 'SERVICE_INFORMATION',
    },
    status_impact: 'SERVICE_INFORMATION',
    severity: 'low',
    service_key: 'rGHU1u87FJnkP6W2GwMi',
    service_name: 'Ranking',
    affected_products: [
      {
        title: 'Ranking',
        id: 'rGHU1u87FJnkP6W2GwMi',
      },
    ],
    uri: 'incidents/fU879N8NogSGvAqh2dqp',
  },
  {
    id: 'heo3hA3QQ3rnMjqxFW5z',
    number: '7918336713067335046',
    begin: '2026-12-08T08:29:00+00:00',
    created: '2026-12-08T08:29:34+00:00',
    end: '2026-12-09T12:45:00+00:00',
    modified: '2026-12-09T12:43:26+00:00',
    external_desc: 'December 2026 spam update',
    updates: [
      {
        created: '2026-12-09T12:43:06+00:00',
        modified: '2026-12-09T12:43:26+00:00',
        when: '2026-12-09T12:43:06+00:00',
        text: 'The rollout was complete as of December 9, 2026.',
        status: 'AVAILABLE',
      },
      {
        created: '2026-12-08T08:29:34+00:00',
        modified: '2026-12-09T12:43:06+00:00',
        when: '2026-12-08T08:29:34+00:00',
        text: 'Released the December 2026 spam update <https://developers.google.com/search/docs/appearance/spam-updates>, which applies globally and to all languages. The rollout may take up to a week to complete.',
        status: 'SERVICE_INFORMATION',
      },
    ],
    most_recent_update: {
      created: '2026-12-09T12:43:06+00:00',
      modified: '2026-12-09T12:43:26+00:00',
      when: '2026-12-09T12:43:06+00:00',
      text: 'The rollout was complete as of December 9, 2026.',
      status: 'AVAILABLE',
    },
    status_impact: 'SERVICE_INFORMATION',
    severity: 'low',
    service_key: 'rGHU1u87FJnkP6W2GwMi',
    service_name: 'Ranking',
    affected_products: [
      {
        title: 'Ranking',
        id: 'rGHU1u87FJnkP6W2GwMi',
      },
    ],
    uri: 'incidents/heo3hA3QQ3rnMjqxFW5z',
  },
  {
    id: 'AXrqxXXdtSjj3672ux7X',
    number: '7395363611541562617',
    begin: '2026-11-24T15:02:00+00:00',
    created: '2026-11-24T15:03:11+00:00',
    end: '2026-12-18T10:10:00+00:00',
    modified: '2026-12-18T10:10:19+00:00',
    external_desc: 'December 2026 core update',
    updates: [
      {
        created: '2026-12-18T10:09:53+00:00',
        modified: '2026-12-18T10:10:19+00:00',
        when: '2026-12-18T10:09:53+00:00',
        text: "The rollout was complete as of December 18, 2026. If you'd like to submit feedback on this update <https://developers.google.com/search/docs/ranking/submit-feedback>, include this hashtag in your submission: #December2026CoreUpdate.",
        status: 'AVAILABLE',
      },
      {
        created: '2026-12-16T16:35:47+00:00',
        modified: '2026-12-18T10:09:53+00:00',
        when: '2026-12-16T16:35:47+00:00',
        text: 'Released the December 2026 core update on December 2, 2026. This core update applies to all locations and languages where Google Search is available. Our guidance about general core updates <https://developers.google.com/search/updates/core-updates> applies. The rollout may take up to 3 weeks to complete.',
        status: 'SERVICE_INFORMATION',
      },
      {
        created: '2026-11-24T15:03:11+00:00',
        modified: '2026-12-16T16:35:47+00:00',
        when: '2026-11-24T15:03:11+00:00',
        text: 'Preannounced the December 2026 core update, which focuses on multiple improvements to how our systems understand and rank relevant content (including for longer and more complex questions), as well as improving personalized results for people who have personalization turned on. This core update applies to all locations and languages where Google Search is available, and our guidance about general core updates <https://developers.google.com/search/docs/appearance/core-updates> applies. This update is scheduled to be released in December 2026.',
        status: 'SERVICE_INFORMATION',
      },
    ],
    most_recent_update: {
      created: '2026-12-18T10:09:53+00:00',
      modified: '2026-12-18T10:10:19+00:00',
      when: '2026-12-18T10:09:53+00:00',
      text: "The rollout was complete as of December 18, 2026. If you'd like to submit feedback on this update <https://developers.google.com/search/docs/ranking/submit-feedback>, include this hashtag in your submission: #December2026CoreUpdate.",
      status: 'AVAILABLE',
    },
    status_impact: 'SERVICE_INFORMATION',
    severity: 'low',
    service_key: 'rGHU1u87FJnkP6W2GwMi',
    service_name: 'Ranking',
    affected_products: [
      {
        title: 'Ranking',
        id: 'rGHU1u87FJnkP6W2GwMi',
      },
    ],
    uri: 'incidents/AXrqxXXdtSjj3672ux7X',
  },
  {
    id: 'mYbNTqV1ytDc2fA8hUz4',
    number: '5843514163606495786',
    begin: '2026-02-05T17:00:00+00:00',
    created: '2026-02-05T17:03:04+00:00',
    end: '2026-02-27T10:00:00+00:00',
    modified: '2026-02-27T10:03:01+00:00',
    external_desc: 'February 2026 Discover update',
    updates: [
      {
        created: '2026-02-27T10:02:36+00:00',
        modified: '2026-02-27T10:03:01+00:00',
        when: '2026-02-27T10:02:36+00:00',
        text: 'The rollout was complete as of February 27, 2026.',
        status: 'AVAILABLE',
      },
      {
        created: '2026-02-05T17:03:04+00:00',
        modified: '2026-02-27T10:02:36+00:00',
        when: '2026-02-05T17:03:04+00:00',
        text: 'Released the February 2026 Discover core update <https://developers.google.com/search/blog/2026/02/discover-core-update> for English language users in the US (will look to expand it to all countries and languages in the future). This update is designed to improve the quality of Discover overall. Our guidance about general core updates <https://developers.google.com/search/docs/appearance/core-updates> and Discover <https://developers.google.com/search/docs/appearance/google-discover> applies. The rollout may take up to 2 weeks to complete.',
        status: 'SERVICE_INFORMATION',
      },
    ],
    most_recent_update: {
      created: '2026-02-27T10:02:36+00:00',
      modified: '2026-02-27T10:03:01+00:00',
      when: '2026-02-27T10:02:36+00:00',
      text: 'The rollout was complete as of February 27, 2026.',
      status: 'AVAILABLE',
    },
    status_impact: 'SERVICE_INFORMATION',
    severity: 'low',
    service_key: 'rGHU1u87FJnkP6W2GwMi',
    service_name: 'Ranking',
    affected_products: [{ title: 'Ranking', id: 'rGHU1u87FJnkP6W2GwMi' }],
    uri: 'incidents/mYbNTqV1ytDc2fA8hUz4',
  },
  {
    id: 'TZF4pLmbzFdoBPP6o3iv',
    number: '8891693348028902943',
    begin: '2026-02-25T03:55:00+00:00',
    created: '2026-02-25T06:33:39+00:00',
    end: '2026-02-25T04:10:00+00:00',
    modified: '2026-02-25T06:34:29+00:00',
    external_desc: 'Serving was experiencing an issue',
    updates: [
      {
        created: '2026-02-25T06:34:29+00:00',
        modified: '2026-02-25T06:34:29+00:00',
        when: '2026-02-25T06:34:29+00:00',
        text: 'We fixed the issue with serving search results. There will be no more updates.',
        status: 'AVAILABLE',
      },
      {
        created: '2026-02-25T06:33:39+00:00',
        modified: '2026-02-25T06:34:29+00:00',
        when: '2026-02-25T06:33:39+00:00',
        text: 'Serving was experiencing an issue.',
        status: 'SERVICE_DISRUPTION',
      },
    ],
    most_recent_update: {
      created: '2026-02-25T06:34:29+00:00',
      modified: '2026-02-25T06:34:29+00:00',
      when: '2026-02-25T06:34:29+00:00',
      text: 'We fixed the issue with serving search results. There will be no more updates.',
      status: 'AVAILABLE',
    },
    status_impact: 'SERVICE_DISRUPTION',
    severity: 'medium',
    service_key: 'pKUD9XkLn3TBLquSpQMD',
    service_name: 'Serving',
    affected_products: [
      {
        title: 'Serving',
        id: 'pKUD9XkLn3TBLquSpQMD',
      },
    ],
    uri: 'incidents/TZF4pLmbzFdoBPP6o3iv',
  },
];

const recording: Recording = {
  provider: 'google_search_status',
  name: 'five entries of the history',
  origin: 'recorded',
  recorded_at: '2026-12-26',
  source: null,
  exchanges: [
    {
      request: { method: 'GET', url: address },
      response: { status: 200, headers: { 'content-type': 'application/json' }, json: incidents },
    },
  ],
};

const byId = (title: string) => {
  const found = incidents.find((incident) => incident.external_desc === title);
  if (found === undefined) throw new Error(`The recording has no ${title}`);
  return found;
};
const answerOf = (title: string, rest: Record<string, unknown>) => {
  const { id, uri, modified, most_recent_update } = byId(title);
  return {
    id,
    title,
    ...rest,
    latest_text: most_recent_update.text,
    url: `https://status.search.google.com/${uri}`,
    modified_at: modified,
  };
};

const core = answerOf('December 2026 core update', {
  kind: 'core',
  state: 'finished',
  announced_on: '2026-11-24',
  starts_on: '2026-12-02',
  ends_on: '2026-12-18',
});
const spam = answerOf('December 2026 spam update', {
  kind: 'spam',
  state: 'finished',
  announced_on: '2026-12-08',
  starts_on: '2026-12-08',
  ends_on: '2026-12-09',
});
const next = answerOf('January 2027 core update', {
  kind: 'core',
  state: 'announced',
  announced_on: '2026-12-16',
  starts_on: null,
  ends_on: null,
});
const discover = answerOf('February 2026 Discover update', {
  kind: 'other',
  state: 'finished',
  announced_on: '2026-02-05',
  starts_on: '2026-02-05',
  ends_on: '2026-02-27',
});

describeConnector(connector, {
  credential: null,
  check: { recording, works: ['updates.read'] },
  reads: {
    ranking_updates: {
      args: {},
      recording,
      answer: [discover, core, spam, next],
      needs: ['0.id', '0.begin', '0.external_desc', '0.affected_products', '0.updates'],
    },
  },
  writes: {},
});

async function updates(json: unknown, args: { since?: string } = {}) {
  const clock = createTestClock();
  const played = replay({
    name: 'changed',
    exchanges: [
      {
        request: { method: 'GET', url: address },
        response: { status: 200, headers: { 'content-type': 'application/json' }, json },
      },
    ],
  });
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000' },
  );
  const operation = connector.reads.ranking_updates;
  return drive(clock, operation.run(context, operation.args.parse(args)));
}

describe('the Search Status Dashboard', () => {
  test('leaves out what had finished before the day that is asked for', async () => {
    const found = await updates(incidents, { since: '2026-12-10' });
    expect(found).toEqual([core, next]);
  });

  test('says that an update is running once it was released and has no end', async () => {
    const { end, ...open } = byId('December 2026 spam update') as ReturnType<typeof byId> & { end?: string };
    const found = await updates([open]);
    expect(found).toMatchObject([{ state: 'running', starts_on: '2026-12-08', ends_on: null }]);
  });

  /** The update that was announced on 16 December, with what Google writes about it afterwards. */
  const announcedThen = (texts: readonly (readonly [when: string, text: string])[], end?: string) => {
    const entry = byId('January 2027 core update');
    const later = texts.map(([when, text]) => ({ when, text }));
    return updates([
      { ...entry, updates: [...later.toReversed(), ...entry.updates], ...(end === undefined ? {} : { end }) },
    ]);
  };
  const on20 = '2027-01-20T18:00:00+00:00';
  const on22 = '2027-01-22T18:00:00+00:00';
  const on30 = '2027-01-30T18:00:00+00:00';

  test.each([
    'The January 2027 core update has been postponed.',
    'Releasing the January 2027 core update is postponed.',
    'Updated the scheduled date.',
    'The rollout has not started.',
    'The January 2027 core update will be released on February 3, 2027.',
    'Rolling out the January 2027 core update on February 3, 2027.',
    'We are planning the rollout for February.',
  ])('leaves an announced update announced after “%s”', async (text) => {
    expect(await announcedThen([[on20, text]])).toMatchObject([
      { state: 'announced', announced_on: '2026-12-16', starts_on: null, ends_on: null },
    ]);
  });

  test.each([
    'Released the January 2027 core update. The rollout may take up to 2 weeks to complete.',
    'Starting to roll out the January 2027 core update.',
    'We started rolling out the January 2027 core update.',
    'The rollout has begun.',
    'Rolling out the January 2027 core update, which is expected to take 2 weeks.',
    'The rollout has started and will take up to 2 weeks.',
    'The January 2027 core update is now rolling out.',
    'The January 2027 core update has been released.',
  ])('takes the day of the words “%s” as the first day of an announced update', async (text) => {
    expect(await announcedThen([[on20, text]])).toMatchObject([
      { state: 'running', announced_on: '2026-12-16', starts_on: '2027-01-20', ends_on: null },
    ]);
  });

  test('takes the day that the release names, also before its end', async () => {
    const found = await announcedThen([
      [on20, 'The schedule was changed.'],
      [on22, 'Released the January 2027 core update on January 19, 2027. It applies to all languages.'],
    ]);
    expect(found).toMatchObject([{ state: 'running', starts_on: '2027-01-19' }]);
  });

  test('keeps the first day when the update is released more widely', async () => {
    const found = await announcedThen([
      [on20, 'Released the January 2027 core update in English.'],
      [on30, 'Released the January 2027 core update to all languages on January 29, 2027.'],
    ]);
    expect(found).toMatchObject([{ starts_on: '2027-01-20' }]);
  });

  test('does not know the first day of an announced update that ended without a release', async () => {
    const found = await announcedThen([[on30, 'The rollout was complete as of January 30, 2027.']], on30);
    expect(found).toMatchObject([{ state: 'finished', starts_on: null, ends_on: '2027-01-30' }]);
  });

  test('knows an announcement by its schedule, whatever its first word is', async () => {
    const entry = byId('January 2027 core update');
    const [first] = entry.updates;
    const text = 'The January 2027 core update is scheduled to be released in January 2027.';
    const found = await updates([{ ...entry, updates: [{ ...first, text }] }]);
    expect(found).toMatchObject([{ state: 'announced', starts_on: null }]);
  });

  test('takes the start that the dashboard gives when it wrote of the update on a later day', async () => {
    const found = await updates([
      { ...byId('December 2026 spam update'), begin: '2026-12-06T18:00:00+00:00' },
    ]);
    expect(found).toMatchObject([{ announced_on: '2026-12-08', starts_on: '2026-12-06' }]);
  });

  test('does not take words about how long a rollout lasts for an announcement', async () => {
    const entry = byId('December 2026 spam update');
    const text = 'Rolling out the December 2026 spam update, which is expected to take a week.';
    const found = await updates([
      { ...entry, updates: entry.updates.slice(-1).map((one) => ({ ...one, text })), end: undefined },
    ]);
    expect(found).toMatchObject([{ state: 'running', starts_on: '2026-12-08' }]);
  });

  test('takes the start of the dashboard when the words of the update are not known', async () => {
    const entry = byId('December 2026 spam update');
    const text = 'Spam systems are being improved.';
    const found = await updates([
      { ...entry, updates: entry.updates.map((one) => ({ ...one, text })), end: undefined },
    ]);
    expect(found).toMatchObject([{ state: 'running', starts_on: '2026-12-08' }]);
  });
});
