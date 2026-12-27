/**
 * The people that MrFix writes to: 126 leads in every stage, two mailboxes at work, six sequences and the mail that
 * came back. Chapter 27 section 12, the screens Leads, LeadDetail, Sequences, SequenceDetail and Mailboxes. Every
 * studio and person here is made up.
 */
import { createHash } from 'node:crypto';
import { buildFile } from '../../builders/mcp_events_platform.ts';
import {
  buildLead,
  buildLeadEvent,
  buildLeadFact,
  buildLeadPerson,
  buildMailbox,
  buildMailHealth,
  buildMailMessage,
  buildMailThread,
  buildOptOutToken,
  buildSequence,
  buildSequenceEnrollment,
  buildSequenceMessage,
  buildSequenceStep,
  buildSuppression,
} from '../../builders/outreach.ts';
import { fixedId } from '../../ids.ts';
import { codonic, people } from '../index.ts';
import {
  approvals,
  audiences,
  campaigns,
  connections,
  leads,
  mailboxes,
  mailThreads,
  products,
  runs,
  sequences,
  tasks,
} from './ids.ts';
import type { Kit } from './kit.ts';
import { keyOf, mails } from './stored.ts';
import { emails, optOutLine } from './texts.ts';

const org_id = codonic.id;
const dana = people.dana.membershipId;
const omar = people.omar.membershipId;
const DAY = 86_400_000;

interface Known {
  readonly name: string;
  readonly domain: string;
  readonly country: string;
  /** What its own page says of its place and its size. */
  readonly city?: string;
  readonly people?: number;
  readonly stage: string;
  readonly person: string;
  readonly role: string;
  readonly why: string;
  readonly fit: number;
  readonly values?: Partial<Parameters<typeof buildLead>[1]>;
}

type LeadKey = keyof typeof leads;
const known: Partial<Record<LeadKey, Known>> = {
  nordlys: {
    name: 'Nordlys Arkitekter',
    domain: 'nordlys-arkitekter.example',
    country: 'NO',
    city: 'Bergen',
    people: 11,
    stage: 'in_conversation',
    person: 'Ingrid Solbakken',
    role: 'Partner, leads QA',
    why: 'Hiring a QA coordinator. Sends a plan set to the municipality most months.',
    fit: 88,
    values: { conversation_step: 'evaluation', next_step: 'Send the agenda for the demo' },
  },
  linje_nord: {
    name: 'Linje Nord Arkitektur',
    domain: 'linje-nord.example',
    country: 'SE',
    stage: 'in_conversation',
    person: 'Tuva Berg',
    role: 'Partner',
    why: 'Three outside engineers on every project, and one person who puts the set together.',
    fit: 84,
    values: { conversation_step: 'evaluation', next_step: 'Demo on Friday' },
  },
  lyngmo: {
    name: 'Tegnestuen Lyngmo',
    domain: 'lyngmo.example',
    country: 'DK',
    city: 'Odense',
    people: 9,
    stage: 'in_conversation',
    person: 'Maja Lyngmo',
    role: 'Partner',
    why: 'Two applications sent back in 2026 for sheets that did not match.',
    fit: 86,
    values: { conversation_step: 'evaluation', next_step: 'Demo, the invitation is accepted' },
  },
  vindfang: {
    name: 'Vindfang Arkitekter',
    domain: 'vindfang.example',
    country: 'NO',
    city: 'Tromsø',
    people: 9,
    stage: 'replied',
    person: 'Marit S.',
    role: 'Partner',
    why: 'Wrote in its own journal about an application that was returned.',
    fit: 81,
  },
  havblik: {
    name: 'Havblik Tegnestue',
    domain: 'havblik.example',
    country: 'DK',
    city: 'Aarhus',
    people: 14,
    stage: 'replied',
    person: 'Karen Juhl',
    role: 'Office manager',
    why: 'Three outside consultants on every project, one sheet list.',
    fit: 77,
  },
  kvist: {
    name: 'Kvist & Vinkel Arkitektkontor',
    domain: 'kvist-vinkel.example',
    country: 'SE',
    city: 'Göteborg',
    people: 6,
    stage: 'in_sequence',
    person: 'Elsa Kvist',
    role: 'Founder',
    why: 'Six people, housing renovations, nobody named for QA.',
    fit: 74,
  },
  sju_soyler: {
    name: 'Sju Søyler Arkitekter',
    domain: 'sju-soyler.example',
    country: 'NO',
    city: 'Trondheim',
    people: 17,
    stage: 'in_sequence',
    person: 'Henrik Moen',
    role: 'QA lead',
    why: 'Has a named QA lead and publishes its quality manual.',
    fit: 79,
  },
  holmen: {
    name: 'Holmen Tegnestue',
    domain: 'holmen.example',
    country: 'DK',
    city: 'Kolding',
    people: 4,
    stage: 'in_sequence',
    person: 'Anders B.',
    role: 'Founder',
    why: 'Four people, school projects for a public client.',
    fit: 71,
  },
  kaldfjord: {
    name: 'Studio Kaldfjord',
    domain: 'kaldfjord.example',
    country: 'NO',
    city: 'Harstad',
    people: 5,
    stage: 'closed',
    person: 'The founder',
    role: 'Founder',
    why: 'Five people, timber housing.',
    fit: 68,
    values: { closed_reason: 'declined', closed_note: 'Asked not to be written to' },
  },
  trade_magazine: {
    name: 'A Nordic trade magazine for builders',
    domain: 'byggmagasin.example',
    country: 'NO',
    stage: 'in_sequence',
    person: 'Aksel Brenne',
    role: 'Editor, digital tools',
    why: 'Wrote twice in 2026 about applications returned for drawing errors.',
    fit: 73,
    values: { kind: 'editor', editor_type: 'journalist' },
  },
  granitt: {
    name: 'Granitt Rådgivende Ingeniører',
    domain: 'granitt.example',
    country: 'NO',
    city: 'Stavanger',
    people: 20,
    stage: 'qualified',
    person: 'Marit Sandvik',
    role: 'Head of design review',
    why: 'Reviews other studios’ plan sets as a paid service.',
    fit: 82,
  },
  papirfly: {
    name: 'Papirfly Arkkitehdit',
    domain: 'papirfly.example',
    country: 'FI',
    city: 'Tampere',
    people: 12,
    stage: 'qualified',
    person: 'Aino Rautio',
    role: 'Partner',
    why: 'Enters competitions, so full sets on short deadlines.',
    fit: 76,
  },
  bjork_betong: {
    name: 'Bjørk & Betong Byggteknikk',
    domain: 'bjork-betong.example',
    country: 'NO',
    city: 'Oslo',
    people: 19,
    stage: 'found',
    person: '',
    role: 'Quality manager',
    why: 'Found on a list of firms certified for public work.',
    fit: 0,
    values: { fit_score: null, fit_summary: null },
  },
  kant: {
    name: 'Kant Arkitekter',
    domain: 'kant.example',
    country: 'DK',
    city: 'Copenhagen',
    people: 10,
    stage: 'won',
    person: 'Jonas Kant',
    role: 'Partner',
    why: 'Asked in a talk how to check a consultant’s sheets.',
    fit: 90,
    values: { conversation_step: 'own_use' },
  },
  stille_hav: {
    name: 'Stille Hav Tegnestue',
    domain: 'stille-hav.example',
    country: 'DK',
    city: 'Aalborg',
    people: 7,
    stage: 'closed',
    person: 'Line Skov',
    role: 'Partner',
    why: 'Small studio, private housing, submits a few sets a year.',
    fit: 64,
    values: { closed_reason: 'no_reply', closed_note: 'No reply after three steps' },
  },
};

const first = [
  'Berg',
  'Fjell',
  'Skog',
  'Havn',
  'Elv',
  'Strand',
  'Myr',
  'Stein',
  'Lund',
  'Dal',
  'Vik',
] as const;
const last = [
  'Arkitekter',
  'Tegnestue',
  'Arkitektkontor',
  'Studio',
  'Arkkitehdit',
  'Byggteknikk',
  'Tegnestuen',
] as const;
const givenNames = [
  'Astrid',
  'Jonas',
  'Liv',
  'Mikkel',
  'Sanna',
  'Erik',
  'Ronja',
  'Petter',
  'Elin',
  'Oskar',
] as const;
const familyNames = [
  'Holm',
  'Dahl',
  'Nygaard',
  'Virtanen',
  'Lindgren',
  'Aas',
  'Krogh',
  'Salo',
  'Moe',
] as const;
const reasons = [
  'Submits sets to the municipality itself, by its own project pages.',
  'A named person checks drawings beside project work.',
  'Works with outside engineers on every project.',
  'Shows a project in the permit phase.',
] as const;
const zoneOfCountry: Readonly<Record<string, string>> = {
  NO: 'Europe/Oslo',
  SE: 'Europe/Stockholm',
  DK: 'Europe/Copenhagen',
  FI: 'Europe/Helsinki',
};
const pick = <Entry>(entries: readonly Entry[], n: number): Entry => entries[n % entries.length] as Entry;

export interface Written {
  readonly lead_id: string;
  readonly person_id: string;
  readonly fact_id: string;
  readonly name: string;
  readonly person: string;
  readonly address: string;
  readonly why: string;
  readonly stage: string;
  readonly kind: string;
}

/** The leads, their people and what is known of them, in the order in which they were found. */
export async function seedLeads(kit: Kit): Promise<readonly Written[]> {
  const { moment, day, later } = kit;
  const written: Written[] = [];
  const lead = async (key: string, id: string, given: Known, days: number) => {
    const at = moment(days, '10:20');
    const isFound = given.stage === 'found';
    const kind = given.values?.kind ?? 'buyer';
    await buildLead(kit, {
      id,
      org_id,
      product_id: products.mrfix,
      campaign_id: campaigns.nordic,
      audience_id: audiences.nordic_studios,
      kind,
      name: given.name,
      domain: given.domain,
      country: given.country,
      ...(given.city === undefined
        ? {}
        : { city: given.city, city_source_url: `https://${given.domain}/about` }),
      ...(given.people === undefined
        ? {}
        : { people_count: given.people, people_count_source_url: `https://${given.domain}/about` }),
      source: 'run',
      source_url: `https://${given.domain}/about`,
      stage: given.stage,
      stage_changed_at: moment(Math.max(days - 3, 0), '11:00'),
      fit_score: isFound ? null : given.fit,
      fit_summary: isFound ? null : given.why,
      owner_member_id: kind === 'editor' ? omar : dana,
      created_at: at,
      ...given.values,
      ...(given.values?.next_step === undefined ? {} : { next_step_due: day(-2) }),
      ...(key === 'havblik' ? { snoozed_until: kit.ahead(83, '07:00') } : {}),
    });
    const person_id = fixedId('lead_person', key);
    const address = `${given.person === '' ? 'post' : (given.person.split(' ')[0] as string).toLowerCase()}@${given.domain}`;
    await buildLeadPerson(kit, {
      id: person_id,
      org_id,
      lead_id: id,
      name: given.person,
      role: given.role,
      email: address,
      email_source_url: `https://${given.domain}/contact`,
      email_read_at: moment(Math.max(days - 1, 1), '10:00'),
      email_check: key === 'papirfly' ? 'bad' : isFound ? 'unchecked' : 'ok',
      timezone: zoneOfCountry[given.country] ?? 'Europe/Oslo',
      language: 'en',
      is_primary: true,
      created_at: at,
    });
    const fact_id = fixedId('lead_fact', key);
    await buildLeadFact(kit, {
      id: fact_id,
      org_id,
      lead_id: id,
      claim: given.why,
      source_url: `https://${given.domain}/about`,
      read_at: moment(Math.max(days - 2, 1), '10:00'),
      quote: given.why,
      used_for: 'observation',
      created_at: at,
    });
    await buildLeadFact(kit, {
      org_id,
      lead_id: id,
      claim: 'Between 3 and 20 people',
      source_url: `https://${given.domain}/team`,
      read_at: moment(Math.max(days - 2, 1), '10:00'),
      used_for: 'trait',
      criterion: '3 to 20 people',
      result: isFound ? 'unknown' : 'met',
      created_at: at,
    });
    const event = (kind_: string, when: Date, values: object) =>
      buildLeadEvent(later, {
        org_id,
        lead_id: id,
        kind: kind_,
        happened_at: when,
        created_at: when,
        ...values,
      });
    await event('found', at, { actor_kind: 'agent', run_id: runs.second_wave, note: 'On a public list' });
    if (!isFound) {
      await event('qualified', moment(Math.max(days - 2, 0), '10:10'), {
        actor_kind: 'agent',
        run_id: runs.second_wave,
        from_stage: 'found',
        to_stage: 'qualified',
        details: { fit_score: given.fit },
      });
    }
    written.push({
      lead_id: id,
      person_id,
      fact_id,
      name: given.name,
      person: given.person,
      address,
      why: given.why,
      stage: given.stage,
      kind,
    });
  };

  const counts = {
    found: 7,
    qualified: 57,
    in_sequence: 33,
    replied: 4,
    in_conversation: 5,
    won: 2,
    closed: 18,
  };
  let n = 0;
  for (const [key, given] of Object.entries(known) as [LeadKey, Known][]) {
    n += 1;
    // A trial that began, or a first try that ended, is older than a studio of this month.
    await lead(key, leads[key], given, ['kant', 'stille_hav'].includes(key) ? 49 : 29 - (n % 4));
  }
  for (const [stage, wanted] of Object.entries(counts)) {
    const there = Object.values(known).filter((entry) => entry.stage === stage).length;
    for (let made = there; made < wanted; made += 1) {
      n += 1;
      const country = pick(['NO', 'SE', 'DK', 'FI'], n);
      const isEditor = stage === 'in_sequence' && made >= wanted - 8;
      const name = isEditor
        ? `${pick(['Bygg', 'Tegning', 'Plan', 'Hus'], made)}${pick(['nytt', 'bladet'], n)}`
        : `${pick(first, n)}${pick(['', ' & Søn', ' Nord', ''], Math.floor(n / 3))} ${pick(last, n)}`;
      await lead(
        `studio ${n}`,
        fixedId('lead', `studio ${n}`),
        {
          name,
          domain: `studio-${n}.example`,
          country,
          stage,
          person: stage === 'found' ? '' : `${pick(givenNames, n)} ${pick(familyNames, n)}`,
          role: isEditor ? 'Editor' : pick(['Partner', 'Project architect', 'Founder'], n),
          why: isEditor ? 'Writes about tools for building applications.' : pick(reasons, n),
          fit: 62 + (n % 24),
          values: {
            ...(isEditor ? { kind: 'editor', editor_type: 'journalist' } : {}),
            ...(stage === 'closed'
              ? { closed_reason: pick(['no_reply', 'declined', 'does_not_fit', 'no_reply'], n) }
              : {}),
            ...(stage === 'in_conversation' ? { conversation_step: 'discovery_held' } : {}),
            ...(stage === 'replied' && made > 2 ? { snoozed_until: kit.ahead(40, '07:00') } : {}),
          },
        },
        stage === 'found' ? 2 : stage === 'closed' || stage === 'won' ? 48 - (n % 6) : 28 - (n % 14),
      );
    }
  }
  await buildLeadPerson(kit, {
    org_id,
    lead_id: leads.nordlys,
    name: 'Jonas Hetland',
    role: 'BIM coordinator',
    email: null,
    email_source_url: null,
    email_read_at: null,
    created_at: moment(28, '10:20'),
  });
  await seedLeadsOfOthers(kit);
  return written;
}

/** A maintainer and a curator: hopsesh writes to no buyer. */
async function seedLeadsOfOthers(kit: Kit): Promise<void> {
  const { moment } = kit;
  await buildLead(kit, {
    id: leads.awesome_list,
    org_id,
    product_id: products.hopsesh,
    campaign_id: campaigns.launch,
    kind: 'curator',
    name: 'A list of command-line tools',
    domain: 'lists.example',
    source: 'person',
    source_url: 'https://lists.example/cli',
    stage: 'qualified',
    stage_changed_at: moment(6, '10:00'),
    fit_score: 80,
    fit_summary: 'It has a part for tools of coding agents',
    owner_member_id: people.lin.membershipId,
    created_by: people.lin.membershipId,
    created_at: moment(8, '10:00'),
  });
  await buildLeadEvent(kit, {
    org_id,
    lead_id: leads.awesome_list,
    kind: 'note',
    actor_kind: 'person',
    done_by: people.lin.membershipId,
    note: 'They take pull requests only, in the order of the alphabet.',
    happened_at: moment(6, '10:05'),
    created_at: moment(6, '10:05'),
  });
}

export async function seedMailboxes(kit: Kit): Promise<void> {
  const { moment, day } = kit;
  const passed = (found: string) => ({ result: 'passed', found, at: moment(0, '06:00').toISOString() });
  const checks = {
    spf: passed('v=spf1 include:_spf.google.com ~all'),
    dkim: passed('2048 bits'),
    dmarc: passed('v=DMARC1; p=quarantine'),
    alignment: passed('The domain of the sender is that of the signature'),
    replies: passed('A reply reaches the mailbox'),
    sender_name: passed('Dana Reyes'),
    separate_domain: passed('reach.codonic.dev'),
    account_limit: passed('2,000 a day'),
  };
  const box = {
    org_id,
    domain: 'reach.codonic.dev',
    account_limit_kind: 'paid',
    opt_out_host: 'reach.codonic.dev',
    header_unsubscribe: true,
    sending_hours: { days: [1, 2, 3, 4, 5], from: '08:00', to: '11:30' },
    checks,
    checked_at: moment(0, '06:00'),
    last_synced_at: moment(0, '08:48'),
    last_full_check_at: moment(0, '02:00'),
    watch_expires_at: kit.ahead(5, '02:00'),
    created_at: moment(36, '10:00'),
  };
  await buildMailbox(kit, {
    ...box,
    id: mailboxes.dana_reach,
    connection_id: connections.gmail_dana,
    owner_member_id: dana,
    address: 'dana@reach.codonic.dev',
    sender_name: 'Dana Reyes',
    state: 'sending',
    state_changed_at: moment(8, '06:00'),
    ramp_started_at: moment(35, '08:00'),
    ramp_step: 5,
    ramp_week_started_at: moment(7, '08:00'),
    cap_today: 14,
    cap_ceiling: 20,
  });
  await buildMailbox(kit, {
    ...box,
    id: mailboxes.omar_reach,
    connection_id: connections.gmail_omar,
    owner_member_id: omar,
    address: 'omar@reach.codonic.dev',
    sender_name: 'Omar Haddad',
    state: 'paused_itself',
    state_before: 'ramping',
    state_reason: 'Two addresses bounced in one day',
    state_changed_at: moment(4, '10:12'),
    paused_at: moment(4, '10:12'),
    resume_not_before: moment(1, '10:12'),
    pause_history: [
      {
        at: moment(4, '10:12').toISOString(),
        signal: 'hard_bounces_1d',
        why: 'Two addresses bounced in one day',
        people_held: 6,
        cap_before: 6,
      },
    ] as never,
    checks: {
      ...checks,
      dmarc: {
        result: 'warning',
        found: 'v=DMARC1; p=none',
        problem: 'The policy asks for nothing',
        at: moment(0, '06:00').toISOString(),
      },
    },
    ramp_started_at: moment(14, '08:00'),
    ramp_step: 2,
    ramp_week_started_at: moment(7, '08:00'),
    cap_today: 6,
    cap_ceiling: 20,
  });
  for (let days = 0; days < 28; days += 1) {
    const weekday = new Date(kit.at(-days * DAY)).getUTCDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const sent = isWeekend ? 0 : days <= 8 ? ([4, 9, 11, 10, 9, 12, 10, 8, 6][days] ?? 0) : days < 20 ? 0 : 5;
    await buildMailHealth(kit, {
      org_id,
      mailbox_id: mailboxes.dana_reach,
      day: day(days),
      planned: isWeekend ? 0 : 11,
      sent,
      hard_bounces: days === 5 ? 1 : 0,
      unsubscribes: days === 0 ? 1 : 0,
      replies_from_people: [2, 1, 0, 0, 2, 1, 1][days] ?? 0,
      automatic_replies: days === 4 ? 1 : 0,
      google_spam_rate: '0.000400',
      cap: 14,
    });
    if (days > 13) continue;
    await buildMailHealth(kit, {
      org_id,
      mailbox_id: mailboxes.omar_reach,
      day: day(days),
      planned: isWeekend || days < 4 ? 0 : 4,
      sent: isWeekend || days < 4 ? 0 : 2,
      hard_bounces: days === 4 ? 2 : 0,
      self_pauses: days === 4 ? 1 : 0,
      replies_from_people: days === 6 ? 1 : 0,
      cap: 6,
    });
  }
}

const bodyFile = (name: keyof typeof mails) => fixedId('file', `mail ${name}`);

async function seedMailFiles(kit: Kit): Promise<void> {
  for (const [name, text] of Object.entries(mails)) {
    await buildFile(kit, {
      id: fixedId('file', `mail ${name}`),
      org_id,
      kind: 'capture',
      state: 'ready',
      name: 'A mail',
      r2_key: keyOf('mail', `${name}.txt`),
      content_type: 'text/plain; charset=utf-8',
      size_bytes: Buffer.byteLength(text),
      ready_at: kit.moment(1, '09:00'),
      created_at: kit.moment(1, '09:00'),
    });
  }
}

type Ends = 'interested' | 'not_now' | 'out_of_office' | 'unsubscribe' | 'bounce';

export async function seedSequences(kit: Kit, written: readonly Written[]): Promise<void> {
  const { moment, later } = kit;
  await seedMailFiles(kit);
  const idsOf = Object.entries(leads);
  const byKey = (key: LeadKey) => written.find(({ lead_id }) => lead_id === leads[key]) as Written;
  const keyOfLead = (lead_id: string) => idsOf.find(([, id]) => id === lead_id)?.[0] as LeadKey | undefined;
  const buyers = written.filter(({ kind }) => kind === 'buyer');
  const inStage = (stage: string) => buyers.filter((entry) => entry.stage === stage);

  const steps = async (
    sequence_id: string,
    texts: readonly { subject?: string; body: string; wait: number }[],
  ) => {
    for (const [n, { subject, body, wait }] of texts.entries()) {
      await buildSequenceStep(kit, {
        id: fixedId('sequence_step', `${sequence_id} ${n + 1}`),
        org_id,
        sequence_id,
        position: n + 1,
        subject: subject ?? null,
        body,
        wait_days: wait,
        author_provider: 'anthropic',
        created_at: moment(12, '10:00'),
      });
    }
  };
  const nordicSteps = [
    { subject: emails.subject, body: emails.first, wait: 0 },
    { body: emails.second, wait: 4 },
    { body: emails.third, wait: 5 },
  ];
  const common = {
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.nordic,
    opt_out_line: optOutLine,
    created_run_id: runs.second_wave,
    language: 'en',
  };

  // The first wave: written to since eight days, and most of it answered or on its way.
  await buildSequence(kit, {
    ...common,
    id: sequences.nordic,
    name: 'Nordic studios, first touch',
    mailbox_id: mailboxes.dana_reach,
    state: 'running',
    state_changed_at: moment(8, '06:48'),
    cap_per_day: 12,
    approval_id: approvals.wave_one,
    started_at: moment(8, '06:48'),
    not_before: moment(8, '07:00'),
    not_after: kit.ahead(9, '16:00'),
    created_at: moment(12, '09:00'),
  });
  await steps(sequences.nordic, nordicSteps);
  const wave = [
    ...inStage('in_conversation'),
    ...inStage('replied'),
    ...inStage('in_sequence'),
    byKey('kaldfjord'),
    ...inStage('closed')
      .filter(({ lead_id }) => keyOfLead(lead_id) === undefined)
      .slice(0, 4),
  ];
  const endOf = (one: Written, n: number): Ends | null => {
    const key = keyOfLead(one.lead_id);
    if (key === 'holmen') return 'out_of_office';
    if (key === 'kaldfjord') return 'unsubscribe';
    if (one.stage === 'in_conversation') return 'interested';
    if (one.stage === 'replied') return key === 'vindfang' ? 'interested' : 'not_now';
    if (one.stage === 'closed') return n % 4 === 0 ? 'bounce' : null;
    return null;
  };
  for (const [n, one] of wave.entries()) {
    const key = keyOfLead(one.lead_id);
    const ends = endOf(one, n);
    const enrollment_id = fixedId('sequence_enrollment', `nordic ${n}`);
    const thread_id =
      key !== undefined && key in mailThreads
        ? mailThreads[key as keyof typeof mailThreads]
        : fixedId('mail_thread', `nordic ${n}`);
    const isHeldBack = n >= wave.length - 2;
    const start = 8 - Math.floor(n / 7);
    const minute = (6 + (n % 7) * 7).toString().padStart(2, '0');
    const sends = [start, start - 4, start - 9].map((days) =>
      days >= 0 ? moment(days, `07:${minute}`) : kit.ahead(-days, `07:${minute}`),
    );
    const repliedAfter = ends === null ? 9 : ends === 'interested' && n % 2 === 0 ? 2 : 1;
    const sent = isHeldBack
      ? 0
      : Math.min(
          repliedAfter,
          sends.filter((at, step) => at <= kit.now && start >= ([0, 4, 9][step] ?? 0)).length,
        );
    const repliedAt =
      ends === null
        ? null
        : key === 'vindfang'
          ? moment(0, '08:12')
          : key === 'kaldfjord'
            ? moment(0, '07:02')
            : new Date(
                Math.min(
                  (sends[Math.max(sent - 1, 0)] as Date).getTime() + DAY + 3_600_000 * 5,
                  kit.now.getTime() - 3_600_000,
                ),
              );
    const isDone = ends === null && sent === 3;
    if (!isHeldBack) {
      const answered = key === 'nordlys' || key === 'linje_nord' || key === 'lyngmo';
      const state =
        ends === null || ends === 'out_of_office'
          ? 'awaiting_reply'
          : ends === 'interested'
            ? key === 'vindfang' || key === 'nordlys'
              ? 'needs_answer'
              : 'handled'
            : 'handled';
      await buildMailThread(kit, {
        id: thread_id,
        org_id,
        mailbox_id: mailboxes.dana_reach,
        lead_id: one.lead_id,
        lead_person_id: one.person_id,
        sequence_id: sequences.nordic,
        gmail_thread_id: `gmail-nordic-${n}`,
        subject: `Plan checks before submission at ${one.name}`,
        state,
        state_changed_at: repliedAt ?? (sends[0] as Date),
        reply_kind: ends,
        last_message_at: repliedAt ?? (sends[Math.max(sent - 1, 0)] as Date),
        ...(answered ? { answered_by_hand_at: moment(4, '14:40') } : {}),
        created_at: sends[0] as Date,
      });
    }
    await buildSequenceEnrollment(kit, {
      id: enrollment_id,
      org_id,
      sequence_id: sequences.nordic,
      lead_id: one.lead_id,
      lead_person_id: one.person_id,
      step_sent: sent,
      thread_id: isHeldBack ? null : thread_id,
      created_at: moment(12, '09:10'),
      state_changed_at: repliedAt ?? moment(8, '07:00'),
      ...(isHeldBack
        ? { state: 'stopped', stopped_reason: 'suppressed' }
        : ends === 'out_of_office'
          ? { state: 'held', held_reason: 'out_of_office', held_until: kit.ahead(7, '06:00') }
          : ends === 'unsubscribe' || ends === 'bounce'
            ? { state: 'stopped', stopped_reason: ends }
            : ends !== null
              ? { state: 'replied' }
              : isDone
                ? { state: 'done' }
                : { state: 'waiting', next_send_at: sends[sent] as Date }),
    });
    for (const position of [1, 2, 3]) {
      const at = sends[position - 1] as Date;
      const isSent = position <= sent;
      const isOpen = !isHeldBack && (ends === null || ends === 'out_of_office');
      const message = await buildSequenceMessage(kit, {
        id: fixedId('sequence_message', `nordic ${n} ${position}`),
        org_id,
        sequence_id: sequences.nordic,
        enrollment_id,
        step_id: fixedId('sequence_step', `${sequences.nordic} ${position}`),
        position,
        subject: position === 1 ? `Plan checks before submission at ${one.name}` : null,
        body: emails.whole(position, one),
        variable_line: position === 1 ? emails.lineOf(one.why) : null,
        lead_fact_id: position === 1 ? one.fact_id : null,
        line_author_provider: 'anthropic',
        state: isSent
          ? ends === 'bounce' && position === sent
            ? 'bounced'
            : 'sent'
          : isOpen
            ? 'planned'
            : 'cancelled',
        ...(isSent
          ? {
              sent_at: at,
              frozen_at: moment(8, '06:48'),
              gmail_message_id: `nordic-${n}-${position}`,
              attempts: 1,
            }
          : {
              frozen_at: moment(8, '06:48'),
              message_hash: createHash('sha256').update(`${enrollment_id} ${position}`).digest(),
            }),
        ...(isSent && ends === 'bounce' && position === sent ? { bounced_at: at } : {}),
        scheduled_at: ends === 'out_of_office' && position === sent + 1 ? kit.ahead(7, '07:30') : at,
        created_at: moment(12, '09:20'),
      });
      if (!isSent) continue;
      await buildMailMessage(later, {
        org_id,
        thread_id,
        gmail_message_id: `nordic-${n}-${position}`,
        direction: 'outbound',
        from_address: 'dana@reach.codonic.dev',
        body_file_id: bodyFile(
          position === 1 ? 'first_touch' : position === 2 ? 'second_touch' : 'third_touch',
        ),
        happened_at: at,
        created_at: at,
        sequence_message_id: message.id as unknown as string,
      });
      await buildLeadEvent(later, {
        org_id,
        lead_id: one.lead_id,
        kind: 'message_sent',
        actor_kind: 'job',
        sequence_id: sequences.nordic,
        thread_id,
        happened_at: at,
        created_at: at,
        details: { position },
      });
    }
    if (sent > 0) {
      await kit.trx
        .updateTable('lead_people')
        .set({ last_written_at: sends[sent - 1] as Date })
        .where('org_id', '=', org_id)
        .where('id', '=', one.person_id)
        .execute();
    }
    if (repliedAt === null || ends === null || isHeldBack) continue;
    const replies: Partial<Record<LeadKey, keyof typeof mails>> = {
      nordlys: 'nordlys_reply',
      linje_nord: 'linje_nord_reply',
      vindfang: 'vindfang_reply',
      lyngmo: 'lyngmo_reply',
      havblik: 'havblik_reply',
      holmen: 'holmen_away',
      kaldfjord: 'kaldfjord_stop',
    };
    const file =
      (key === undefined ? undefined : replies[key]) ??
      (ends === 'bounce' ? 'bounce' : ends === 'not_now' ? 'havblik_reply' : 'lyngmo_reply');
    await buildMailMessage(later, {
      ...(key === undefined ? {} : { id: fixedId('mail_message', key) }),
      org_id,
      thread_id,
      gmail_message_id: `nordic-${n}-reply`,
      direction: 'inbound',
      from_address: ends === 'bounce' ? 'mailer-daemon@mail.example' : one.address,
      headers: ends === 'out_of_office' ? { 'Auto-Submitted': 'auto-replied' } : {},
      body_file_id: bodyFile(file),
      happened_at: repliedAt,
      created_at: repliedAt,
      reply_kind: ends,
      reply_detail: {
        interested: key === 'nordlys' || key === 'vindfang' ? 'asks_question' : 'wants_to_go_on',
        not_now: 'later',
        out_of_office: 'away',
        unsubscribe: 'asks_to_stop',
        bounce: 'hard',
      }[ends],
      sort_confidence: ends === 'bounce' ? null : '0.960',
      sorted_by: ends === 'bounce' || ends === 'out_of_office' ? 'header_rule' : 'model',
      sorted_run_id: ends === 'interested' ? runs.sort_replies : null,
      sorted_at: repliedAt,
      sort_words: ends === 'not_now' ? 'until March' : null,
      ...(ends === 'out_of_office' ? { return_date: kit.day(-6) } : {}),
      ...(ends === 'not_now' ? { later_date: kit.day(-83) } : {}),
    });
    await buildLeadEvent(later, {
      org_id,
      lead_id: one.lead_id,
      kind: 'reply_received',
      actor_kind: 'recipient',
      sequence_id: sequences.nordic,
      thread_id,
      reply_kind: ends,
      happened_at: repliedAt,
      created_at: repliedAt,
    });
    if (one.stage === 'in_conversation') {
      const when = new Date(Math.min(repliedAt.getTime() + 2 * 3_600_000, kit.now.getTime() - 60_000));
      await buildLeadEvent(later, {
        org_id,
        lead_id: one.lead_id,
        kind: 'stage_changed',
        actor_kind: 'person',
        done_by: dana,
        from_stage: 'replied',
        to_stage: 'in_conversation',
        happened_at: when,
        created_at: when,
      });
    }
    if (key === 'nordlys' || key === 'linje_nord' || key === 'lyngmo') {
      await buildLeadEvent(later, {
        org_id,
        lead_id: one.lead_id,
        kind: 'outcome_recorded',
        actor_kind: 'person',
        done_by: dana,
        outcome_type: 'demo_booked',
        outcome_on: kit.day(4),
        happened_at: moment(4, '14:45'),
        created_at: moment(4, '14:45'),
        note: 'A demo is booked',
      });
      await buildMailMessage(later, {
        org_id,
        thread_id,
        gmail_message_id: `nordic-${n}-by-hand`,
        direction: 'outbound',
        from_address: 'dana@reach.codonic.dev',
        body_file_id: bodyFile('nordlys_by_hand'),
        happened_at: moment(4, '14:40'),
        created_at: moment(4, '14:40'),
      });
    }
    if (ends === 'unsubscribe') {
      await buildLeadEvent(later, {
        org_id,
        lead_id: one.lead_id,
        kind: 'suppressed',
        actor_kind: 'job',
        happened_at: repliedAt,
        created_at: repliedAt,
        note: 'Asked to be taken off the list',
      });
    }
  }

  const planned = async (
    id: string,
    folk: readonly Written[],
    count: number,
    states: { person: object; message: string },
  ) => {
    for (const [n, one] of folk.entries()) {
      const enrollment_id = fixedId('sequence_enrollment', `${id} ${n}`);
      await buildSequenceEnrollment(kit, {
        id: enrollment_id,
        org_id,
        sequence_id: id,
        lead_id: one.lead_id,
        lead_person_id: one.person_id,
        created_at: moment(1, '22:12'),
        ...states.person,
      });
      for (let position = 1; position <= count; position += 1) {
        await buildSequenceMessage(later, {
          id: fixedId('sequence_message', `${id} ${n} ${position}`),
          org_id,
          sequence_id: id,
          enrollment_id,
          step_id: fixedId('sequence_step', `${id} ${position}`),
          position,
          subject: position === 1 ? emails.subject : null,
          body: emails.whole(position, one),
          variable_line: position === 1 ? emails.lineOf(one.why) : null,
          lead_fact_id: position === 1 ? one.fact_id : null,
          line_author_provider: 'anthropic',
          state: states.message,
          created_at: moment(1, '22:12'),
          ...(states.message === 'sent'
            ? {
                sent_at: moment(42 - position * 3, '08:10'),
                frozen_at: moment(42, '08:00'),
                gmail_message_id: `${id}-${n}-${position}`,
              }
            : {}),
        });
      }
    }
  };
  const qualified = inStage('qualified').filter(({ lead_id }) => lead_id !== leads.papirfly);
  await buildSequence(kit, {
    ...common,
    id: sequences.second_wave,
    name: 'Nordic studios, second wave',
    mailbox_id: mailboxes.dana_reach,
    state: 'waiting_for_approval',
    state_changed_at: moment(1, '22:14'),
    cap_per_day: 12,
    approval_id: approvals.second_wave,
    not_before: kit.ahead(1, '07:00'),
    not_after: kit.ahead(16, '16:00'),
    created_at: moment(1, '22:10'),
  });
  await steps(sequences.second_wave, nordicSteps);
  await planned(sequences.second_wave, secondWave(written), 3, { person: {}, message: 'planned' });

  await buildSequence(kit, {
    ...common,
    id: sequences.consultancies,
    name: 'Engineering consultancies, first touch',
    campaign_id: null,
    mailbox_id: mailboxes.dana_reach,
    cap_per_day: 12,
    note: 'It waits until wave one has been read.',
    created_at: moment(3, '10:00'),
  });
  await steps(sequences.consultancies, nordicSteps);
  await planned(sequences.consultancies, qualified.slice(38), 3, { person: {}, message: 'planned' });

  await buildSequence(kit, {
    ...common,
    id: sequences.second_look,
    name: 'Not now, a second look',
    mailbox_id: mailboxes.dana_reach,
    cap_per_day: 5,
    not_before: kit.ahead(83, '07:00'),
    created_at: moment(2, '10:00'),
  });
  await steps(sequences.second_look, [
    { subject: 'You asked me to come back after March', body: emails.first, wait: 0 },
  ]);
  await planned(
    sequences.second_look,
    inStage('replied').filter(({ lead_id }) => lead_id !== leads.vindfang),
    1,
    { person: {}, message: 'planned' },
  );

  await buildSequence(kit, {
    ...common,
    id: sequences.danish,
    name: 'Danish studios, pilot',
    campaign_id: campaigns.mrfix_autumn,
    mailbox_id: mailboxes.dana_reach,
    state: 'finished',
    cap_per_day: 6,
    approval_id: approvals.danish_pilot,
    started_at: moment(42, '08:00'),
    not_before: moment(42, '08:00'),
    not_after: moment(33, '16:00'),
    finished_at: moment(33, '08:20'),
    state_changed_at: moment(33, '08:20'),
    created_at: moment(46, '10:00'),
  });
  await steps(sequences.danish, nordicSteps);
  await planned(
    sequences.danish,
    [
      ...inStage('won'),
      ...inStage('closed')
        .filter(({ lead_id }) => lead_id !== leads.kaldfjord)
        .slice(4),
    ],
    3,
    { person: { state: 'done', step_sent: 3 }, message: 'sent' },
  );

  await seedTradePress(kit, written, steps);
  await seedList(kit);
}

/** The 38 studios of the wave that waits for a yes. */
export const secondWave = (written: readonly Written[]): readonly Written[] =>
  written
    .filter(
      ({ kind, stage, lead_id }) => kind === 'buyer' && stage === 'qualified' && lead_id !== leads.papirfly,
    )
    .slice(0, 38);

async function seedTradePress(
  kit: Kit,
  written: readonly Written[],
  steps: (id: string, texts: readonly { subject?: string; body: string; wait: number }[]) => Promise<void>,
): Promise<void> {
  const { moment, later } = kit;
  await buildSequence(kit, {
    org_id,
    id: sequences.trade_press,
    name: 'Trade press, first note',
    product_id: products.mrfix,
    lead_kind: 'editor',
    mailbox_id: mailboxes.omar_reach,
    state: 'paused_itself',
    state_reason: 'Its mailbox stopped: two addresses bounced in one day',
    state_changed_at: moment(4, '10:12'),
    paused_at: moment(4, '10:12'),
    cap_per_day: 4,
    approval_id: approvals.press,
    started_at: moment(6, '08:00'),
    not_before: moment(6, '08:00'),
    not_after: kit.ahead(10, '16:00'),
    opt_out_line: optOutLine,
    created_at: moment(9, '10:00'),
  });
  await steps(sequences.trade_press, [
    { subject: 'Applications that come back for drawing errors', body: emails.press, wait: 0 },
    {
      body: 'One number, in case it is of use for a piece: a first review of a 40-sheet set takes about 12 minutes.',
      wait: 5,
    },
  ]);
  const editors = written.filter(({ kind }) => kind === 'editor').slice(0, 9);
  for (const [n, one] of editors.entries()) {
    const isBounced = n === 7 || n === 6;
    const wasWritten = n < 8;
    const thread_id =
      n === 0
        ? mailThreads.trade_magazine
        : n === 1
          ? mailThreads.unsorted
          : fixedId('mail_thread', `press ${n}`);
    const at = moment(isBounced ? 4 : 5 + (n % 2), `09:${10 + n * 4}`);
    const enrollment_id = fixedId('sequence_enrollment', `press ${n}`);
    if (wasWritten) {
      await buildMailThread(kit, {
        id: thread_id,
        org_id,
        mailbox_id: mailboxes.omar_reach,
        lead_id: one.lead_id,
        lead_person_id: one.person_id,
        sequence_id: sequences.trade_press,
        gmail_thread_id: `gmail-press-${n}`,
        subject: 'Applications that come back for drawing errors',
        state: n === 1 ? 'needs_reading' : isBounced ? 'handled' : 'awaiting_reply',
        reply_kind: isBounced ? 'bounce' : null,
        last_message_at: n === 1 ? moment(0, '08:20') : at,
        created_at: at,
      });
    }
    await buildSequenceEnrollment(kit, {
      id: enrollment_id,
      org_id,
      sequence_id: sequences.trade_press,
      lead_id: one.lead_id,
      lead_person_id: one.person_id,
      step_sent: wasWritten ? 1 : 0,
      thread_id: wasWritten ? thread_id : null,
      created_at: moment(8, '10:00'),
      ...(isBounced
        ? { state: 'stopped', stopped_reason: 'bounce' }
        : n === 1
          ? { state: 'replied' }
          : { state: 'held', held_reason: 'mailbox_stopped', held_until: null }),
    });
    for (const position of [1, 2]) {
      const isSent = wasWritten && position === 1;
      await buildSequenceMessage(kit, {
        id: fixedId('sequence_message', `press ${n} ${position}`),
        org_id,
        sequence_id: sequences.trade_press,
        enrollment_id,
        step_id: fixedId('sequence_step', `${sequences.trade_press} ${position}`),
        position,
        subject: position === 1 ? 'Applications that come back for drawing errors' : null,
        body: emails.press,
        state: isSent ? (isBounced ? 'bounced' : 'sent') : isBounced || n === 1 ? 'cancelled' : 'planned',
        ...(isSent ? { sent_at: at, gmail_message_id: `press-${n}` } : {}),
        ...(isSent && isBounced ? { bounced_at: new Date(at.getTime() + 60_000) } : {}),
        scheduled_at: isSent ? at : kit.ahead(1, '09:00'),
        created_at: moment(8, '10:00'),
      });
    }
    if (!wasWritten) continue;
    await buildMailMessage(later, {
      org_id,
      thread_id,
      gmail_message_id: `press-${n}`,
      direction: 'outbound',
      from_address: 'omar@reach.codonic.dev',
      body_file_id: bodyFile('trade_magazine_note'),
      happened_at: at,
      created_at: at,
      sequence_message_id: fixedId('sequence_message', `press ${n} 1`),
    });
    if (!isBounced && n !== 1) continue;
    const back = n === 1 ? moment(0, '08:20') : new Date(at.getTime() + 60_000);
    await buildMailMessage(later, {
      org_id,
      thread_id,
      gmail_message_id: `press-${n}-reply`,
      direction: 'inbound',
      from_address: isBounced ? 'mailer-daemon@mail.example' : one.address,
      body_file_id: bodyFile(isBounced ? 'bounce' : 'unsorted_reply'),
      happened_at: back,
      created_at: back,
      ...(isBounced
        ? { reply_kind: 'bounce', reply_detail: 'hard', sorted_by: 'header_rule', sorted_at: back }
        : {}),
    });
  }
  await kit.trx
    .updateTable('tasks')
    .set({ record_id: mailThreads.unsorted })
    .where('org_id', '=', org_id)
    .where('id', '=', tasks.unsorted_reply)
    .execute();
}

/** The 23 entries of the do-not-contact list, one of them lifted since. */
async function seedList(kit: Kit): Promise<void> {
  const { moment } = kit;
  const token = await buildOptOutToken(kit, {
    org_id,
    mailbox_id: mailboxes.dana_reach,
    address: 'office@studio-off.example',
    used_at: moment(38, '10:00'),
    created_at: moment(40, '08:00'),
  });
  const entry = (n: number, values: Partial<Parameters<typeof buildSuppression>[1]>, days: number) =>
    buildSuppression(kit, {
      org_id,
      value: `person-${n}@studio-off.example`,
      added_at: moment(days, '10:00'),
      created_at: moment(days, '10:00'),
      ...values,
    });
  for (let n = 1; n <= 8; n += 1) {
    await entry(
      n,
      { reason: 'Known to a member, written to by hand', added_by: n % 2 === 0 ? omar : dana },
      40 - n,
    );
  }
  for (let n = 9; n <= 13; n += 1)
    await entry(n, { source: 'hard_bounce', reason: 'The address bounced' }, n - 5);
  for (const [n, value] of [
    'kant.example',
    'studio-one.example',
    'studio-two.example',
    'studio-three.example',
  ].entries()) {
    await entry(20 + n, { kind: 'domain', value, reason: 'A customer', added_by: dana }, 21 + n);
  }
  await entry(
    30,
    { value: 'the@kaldfjord.example', source: 'reply', reason: 'Asked to be taken off the list' },
    0,
  );
  await entry(
    31,
    {
      value: 'office@studio-off.example',
      source: 'opt_out_link',
      reason: 'Used the link',
      opt_out_token_id: token.id as unknown as string,
    },
    38,
  );
  await entry(32, { source: 'complaint', reason: 'Marked a mail as spam' }, 36);
  await entry(33, { source: 'address_changed', reason: 'Left the studio' }, 20);
  await entry(
    34,
    { lifted_at: moment(10, '12:00'), lifted_by: dana, lift_reason: 'Wrote to us by themselves' },
    30,
  );
}
