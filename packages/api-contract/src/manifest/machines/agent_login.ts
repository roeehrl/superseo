/**
 * The agent login and the API token: chapter 21 section 17, with chapter 24 section 5.
 */
import { z } from 'zod';
import type { Machine, MachineState } from './shape.b.ts';

const agentLoginStates = [
  {
    key: 'pending',
    meaning: 'A client asked. The person has not answered',
    seen: 'OAuthApprove: the client, where it returns to, the organization, the levels',
  },
  {
    key: 'active',
    meaning: "The agent can call, at the lower of its level and the person's role today",
    seen: 'AgentLogins: the client, the level, the last call, Revoke. The agent bar when it shows its work',
  },
  {
    key: 'expired',
    meaning: 'Its time ran out',
    seen: 'AgentLogins, under ended, with "expired"',
    end: true,
  },
  {
    key: 'ended',
    meaning: 'A person ended it, or the platform did',
    seen: 'AgentLogins, under ended, with by whom and why',
    end: true,
  },
  { key: 'refused', meaning: 'The person said no, or did not answer', seen: 'Not listed', end: true },
] as const satisfies readonly MachineState[];

export const agentLoginStateSchema = z.enum(agentLoginStates.map((state) => state.key));
export type AgentLoginState = z.infer<typeof agentLoginStateSchema>;

/** `mcp_logins.state`. Chapter 21 section 17. */
export const agentLoginMachine = {
  record: 'Agent login',
  table: 'mcp_logins',
  state_column: 'state',
  states: agentLoginStates,
  initial: 'pending',
  transitions: [
    {
      from: [],
      to: ['pending'],
      cause: 'An MCP client starts the sign-in',
      who: ['client'],
      operations: [],
      events: [],
      refused_when: ["The client's return address does not match its registration"],
      source: '21 §17 row 1',
    },
    {
      from: ['pending'],
      to: ['active'],
      cause: 'The person approves an organization and a level',
      who: ['person_only'],
      operations: ['mcp.login_approve'],
      events: ['login.approved'],
      refused_when: ["The level is above the person's role", 'The page is framed'],
      source: '21 §17 row 2',
    },
    {
      from: ['pending'],
      to: ['refused'],
      cause: 'The person declines, or 10 minutes pass',
      who: ['person_only', 'job'],
      who_when: 'The job when 10 minutes pass',
      operations: ['mcp.login_refuse'],
      events: ['login.refused'],
      refused_when: [],
      source: '21 §17 row 3',
    },
    {
      from: ['active'],
      to: ['active'],
      cause: 'A refresh. Read only and Operate get 30 more days',
      who: ['client'],
      operations: [],
      events: [],
      refused_when: ['A refresh token used twice ends the login'],
      source: '21 §17 row 4',
    },
    {
      from: ['active'],
      to: ['expired'],
      cause: '30 days with no use. Administer: 8 hours after approval',
      who: ['job'],
      operations: [],
      events: ['login.expired'],
      refused_when: [],
      source: '21 §17 row 5',
    },
    {
      from: ['active'],
      to: ['ended'],
      cause:
        "The person ends it, or an admin ends a member's. A refresh token is used twice. The member is removed",
      who: ['viewer', 'admin', 'platform_admin', 'job'],
      who_when:
        "A viewer for their own, an admin for a member's. On the admin server anyone for their own, the owner for everyone's",
      operations: ['mcp.login_end', 'member.remove', 'staff.remove'],
      events: ['login.ended'],
      refused_when: [],
      note: "On the admin server the owner may end anyone's login, and everyone else their own (20 §4). member.remove is agents: never (20 §3).",
      source: '21 §17 row 6',
    },
  ],
  events: ['login.approved', 'login.refused', 'login.expired', 'login.ended'],
  timers: [
    {
      key: 'unanswered',
      starts: 'A client asked',
      value: '10 minutes',
      lasts: { unit: 'minute', counts: [10] },
      result: 'refused',
      field: null,
      status: 'proposed',
      source: '21 §17',
    },
    {
      key: 'authorization_code',
      starts: 'The person approved',
      value: '60 seconds',
      lasts: { unit: 'second', counts: [60] },
      result: 'The code is refused',
      field: null,
      status: 'other_chapter',
      source: '21 §17, 21 §22',
    },
    {
      key: 'access_token',
      starts: 'The token was issued',
      value: '15 minutes',
      lasts: { unit: 'minute', counts: [15] },
      result: 'The client has to refresh',
      field: null,
      status: 'other_chapter',
      source: '21 §17, 21 §22',
    },
    {
      key: 'renewal',
      starts: 'The last refresh of a Read only or Operate login',
      value: '30 days with no use',
      lasts: { unit: 'day', counts: [30] },
      result: 'expired',
      field: null,
      status: 'decided',
      note: 'On the admin server every login lasts 8 hours (24 §12)',
      source: '21 §17, 21 §22',
    },
    {
      key: 'administer',
      starts: 'An Administer login was approved',
      value: '8 hours',
      lasts: { unit: 'hour', counts: [8] },
      result: 'expired',
      field: null,
      status: 'decided',
      source: '21 §17, 21 §22',
    },
    {
      key: 'ending_holds',
      starts: 'The login was ended',
      value: 'Within 10 seconds',
      lasts: { unit: 'second', counts: [10] },
      result: 'No call of it is answered',
      field: null,
      status: 'other_chapter',
      source: '21 §17, 24 §5',
    },
  ],
  rules: [
    'Timers: the authorization code lasts 60 seconds, an access token 15 minutes. Ending a login holds within 10 seconds (24 §5). A lowered role needs no change of state: the lower of level and role applies on the next call.',
  ],
  source: '21 §17',
} as const satisfies Machine<AgentLoginState>;

const apiTokenStates = [
  { key: 'active', meaning: 'The token can call', seen: null },
  { key: 'expired', meaning: 'Its time ran out', seen: null, end: true },
  { key: 'revoked', meaning: 'It was revoked', seen: null, end: true },
] as const satisfies readonly MachineState[];

export const apiTokenStateSchema = z.enum(apiTokenStates.map((state) => state.key));
export type ApiTokenState = z.infer<typeof apiTokenStateSchema>;

/** `api_tokens`. Chapter 21 section 17. */
export const apiTokenMachine = {
  record: 'API token',
  table: 'api_tokens',
  state_column: 'state',
  states: apiTokenStates,
  initial: 'active',
  transitions: [
    {
      from: [],
      to: ['active'],
      cause: 'A person makes it, after a fresh sign-in',
      who: ['person_only'],
      operations: ['mcp.token_create'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The level is no higher than the role of the person (24 §5).',
      source: '21 §17, the API token',
    },
    {
      from: ['active'],
      to: ['expired'],
      cause: 'Its expiry passes, 90 days at most',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §17, the API token',
    },
    {
      from: ['active'],
      to: ['revoked'],
      who_when: 'An admin for member.remove. On the admin server the owner for staff.remove',
      cause: 'It is revoked, or its member is removed',
      who: ['viewer', 'admin', 'platform_admin'],
      operations: ['mcp.token_revoke', 'member.remove', 'staff.remove'],
      events: [],
      refused_when: [],
      derived: true,
      note: "member.remove ends the member's API tokens at once, and is agents: never (20 §3).",
      source: '21 §17, the API token',
    },
  ],
  events: [],
  timers: [
    {
      key: 'expiry',
      starts: 'The token was made',
      value: 'At most 90 days',
      lasts: { unit: 'day', counts: [90] },
      result: 'expired',
      field: null,
      status: 'other_chapter',
      source: '21 §17, 24 §5',
    },
  ],
  note: 'Chapter 21 gives the three states in a sentence and names no event. Chapter 27 lists no state among the fields, so `api_tokens.state` holds the words of chapter 21.',
  source: '21 §17, the API token',
} as const satisfies Machine<ApiTokenState>;
