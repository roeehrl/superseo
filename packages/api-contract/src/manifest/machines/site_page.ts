/** Page of the product's site. Chapter 21 section 25, owned by chapter 09 sections 3 and 5.5. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const sitePageStates = [
  {
    key: 'new',
    meaning: 'It was found and not judged yet',
    seen: null,
  },
  {
    key: 'ok',
    meaning: 'Nothing is asked of it',
    seen: null,
  },
  {
    key: 'needs_refresh',
    meaning: 'One of the refresh triggers marked it',
    seen: null,
  },
  {
    key: 'competing',
    meaning: 'It and another page of the site answer one query group, and the engine swaps them',
    seen: null,
  },
  {
    key: 'weak',
    meaning: 'It earns little and can pull other pages down',
    seen: null,
  },
  {
    key: 'retired',
    meaning: 'It was merged into another page or removed',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const sitePageStateSchema = z.enum(sitePageStates.map((state) => state.key));
export type SitePageState = z.infer<typeof sitePageStateSchema>;

/** `site_pages.state`. */
export const sitePageMachine = {
  record: "Page of the product's site",
  table: 'site_pages',
  state_column: 'state',
  initial: 'new',
  states: sitePageStates,
  transitions: [
    {
      from: [],
      to: ['new'],
      cause: 'The page inventory finds it',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '09 §3',
    },
    {
      from: ['new'],
      to: ['ok'],
      cause: 'It was read and nothing marks it',
      who: ['job', 'supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'No chapter gives the rule. It is the state of a page that no trigger marks',
      source: '09 §3',
    },
    {
      from: ['new', 'ok', 'weak'],
      to: ['needs_refresh'],
      cause:
        'A refresh trigger: a fact on it changed, it is 12 months old, or 6 for a comparison or a product page, its figures declined for two windows, it is seen and not clicked, or a product it names moved',
      who: ['job', 'supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '09 §5.5',
    },
    {
      from: ['new', 'ok', 'needs_refresh', 'weak'],
      to: ['competing'],
      cause:
        'For one query group in one window two pages of the site each have 20% of the impressions and at least 20 impressions, and the page shown changed on 5 days or more',
      who: ['supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The Analyst marks both pages, and the supervisor records it',
      source: '09 §5.5',
    },
    {
      from: ['new', 'ok', 'needs_refresh'],
      to: ['weak'],
      cause: 'A reading finds it weak',
      who: ['supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'No chapter gives a rule that sets `weak`. 09 §2 calls a section weak that pulls product pages down, and `search.section_prune` asks for no impressions for three windows',
      source: '09 §3',
    },
    {
      from: ['needs_refresh', 'competing', 'weak'],
      to: ['ok'],
      cause: 'The work on it is live and its cause is gone',
      who: ['job', 'supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '09 §5.5',
    },
    {
      from: ['new', 'ok', 'needs_refresh', 'competing', 'weak'],
      to: ['retired'],
      cause: 'It was merged into another page with a redirect, or removed',
      who: ['job', 'supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '09 §5.5',
    },
  ],
  events: [],
  timers: [],
  note: 'Chapter 09 lists the values and gives the rules for `needs_refresh` and `competing` only. `source.page_update` sets the kind, the query group or the file, or marks the page to be left alone, and moves no state. No chapter names an event.',
  source: '21 §25 row 2, 09 §3',
} as const satisfies RecordMachine<SitePageState>;
