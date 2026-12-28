/** A day of the log as the mockup has it: people, coding agents, the platform's agents, support and refusals. */
import { randomUUID } from 'node:crypto';
import {
  buildAccessEntry,
  buildAuditEntry,
  buildMcpCall,
  buildSupportSession,
} from '../../../../packages/testing/src/builders/mcp_events_platform.ts';
import { buildProduct } from '../../../../packages/testing/src/builders/product.ts';
import { codonic, type Fill, hours, minutes, people, staff } from '../support/index.ts';

const fill: Fill = async ({ app }) => {
  const { build } = app;
  const org_id = codonic.id;
  await app.agent.operate.ok('product.list', {});
  const { items } = (await app.as.owner.ok('mcp.login_list', {})) as {
    items: readonly { id: string; level: string }[];
  };
  const login_id = items.find(({ level }) => level === 'operate')?.id;
  if (login_id === undefined) throw new Error('Dana has no login at Operate');
  const pad = await buildProduct(build, { org_id, key: 'pad', name: 'Pad' });
  const dana = {
    caller_kind: 'person',
    membership_id: people.dana.membershipId,
    person_name: people.dana.name,
  };
  const lin = {
    caller_kind: 'person',
    membership_id: people.lin.membershipId,
    person_name: people.lin.name,
  };
  const agent = {
    ...dana,
    caller_kind: 'person_agent',
    login_id,
    client_name: 'Claude Code',
    channel: 'connector',
  };
  const ofPlatform = (agent_type: string) => ({
    caller_kind: 'platform_agent',
    agent_type,
    product_id: pad.id,
    channel: null,
  });
  const about = (record_kind: string, record_name: string) => ({
    record_kind,
    record_name,
    record_id: randomUUID(),
  });
  const rows: readonly (readonly [
    ago: number,
    row: Omit<Parameters<typeof buildAuditEntry>[1], 'org_id'>,
  ])[] = [
    [0.1, { ...agent, operation: 'draft.save', ...about('draft', 'LinkedIn post, version 4') }],
    [
      0.3,
      {
        ...lin,
        operation: 'approval.give',
        effect: 'DANGER',
        channel: 'phone',
        ...about('approval', 'Reply to a studio in Bergen'),
      },
    ],
    [
      0.4,
      {
        ...agent,
        operation: 'settings.autonomy_set',
        effect: 'DANGER',
        outcome: 'refused',
        refusal_reason: 'level',
        needed: 'administer',
      },
    ],
    [0.5, { ...lin, operation: 'lead.stage_set', ...about('lead', 'A studio in Oslo') }],
    [
      0.6,
      {
        ...ofPlatform('supervisor'),
        operation: 'task.create',
        outcome: 'refused',
        refusal_reason: 'scope',
        ...about('task', 'A thread about hopsesh'),
      },
    ],
    [0.9, { ...dana, operation: 'draft.save', ...about('draft', 'LinkedIn post, version 3') }],
    [
      1.2,
      {
        ...agent,
        operation: 'approval.request',
        effect: 'DANGER',
        outcome: 'pending_approval',
        ...about('approval', 'Bluesky and Mastodon posts for hopsesh 0.9'),
      },
    ],
    [2, { ...ofPlatform('sorter'), operation: 'suppression.add', ...about('suppression', '1 address') }],
    [
      12,
      {
        ...ofPlatform('outreach'),
        operation: 'outreach.sequence_start',
        effect: 'DANGER',
        outcome: 'pending_approval',
        ...about('sequence', 'Second wave, 38 more studios'),
      },
    ],
    [
      13,
      {
        ...ofPlatform('drafter'),
        operation: 'approval.request',
        effect: 'DANGER',
        outcome: 'released',
        ...about('approval', 'Answer to a question on Bluesky'),
      },
    ],
    [
      15,
      {
        caller_kind: 'job',
        job_kind: 'decision.default',
        channel: null,
        operation: 'decision.apply',
        reason: 'Nobody answered in 48 hours',
        ...about('decision', 'Which place first'),
      },
    ],
    [
      17,
      {
        ...dana,
        channel: 'phone',
        operation: 'placement.record',
        ...about('placement', 'Answer in a drawing forum'),
      },
    ],
  ];
  for (const [ago, row] of rows) await buildAuditEntry(build, { org_id, at: build.at(-hours(ago)), ...row });
  // The agents prepare overnight.
  for (let ago = 1; ago < 23; ago += 1)
    for (let more = 0; more < 1 + ((ago * 7) % 5); more += 1)
      await buildAuditEntry(build, {
        org_id,
        at: build.at(-hours(ago) - minutes(more)),
        ...ofPlatform('drafter'),
        operation: 'draft.save',
        ...about('draft', 'A reply that is being prepared'),
      });
  for (const [ago, operation, outcome, effect] of [
    [0.1, 'draft.save', 'ok', 'WRITE'],
    [0.2, 'draft.check', 'ok', 'READ'],
    [0.4, 'settings.autonomy_set', 'refused', 'DANGER'],
    [1.2, 'approval.request', 'pending_approval', 'DANGER'],
  ] as const)
    await buildMcpCall(build, {
      org_id,
      login_id,
      identity_id: people.dana.identityId,
      client_name: 'Claude Code',
      operation,
      outcome,
      effect,
      ...(outcome === 'refused' ? { refusal_reason: 'level', needed: 'administer' } : {}),
      at: build.at(-hours(ago)),
    });
  await buildAccessEntry(build, {
    org_id,
    at: build.at(-hours(6)),
    ...{ caller_kind: 'platform_agent', agent_type: 'auditor' },
    subject: 'codonic/site · docs/install.md',
  });
  await buildAccessEntry(build, {
    org_id,
    at: build.at(-hours(7)),
    caller_kind: 'platform_agent',
    agent_type: 'sorter',
    kind: 'mail_thread',
    subject: 'Outreach mailbox',
  });
  await buildAccessEntry(build, {
    org_id,
    at: build.at(-hours(9)),
    caller_kind: 'job',
    job_kind: 'browser.keep_alive',
    kind: 'sign_in_code',
    subject: 'login@directory.example',
    site: 'directory.example',
  });
  const session = await buildSupportSession(build, {
    org_id,
    identity_id: staff.support.identityId,
    reads_as_role: 'member',
    reads_as_membership_id: people.lin.membershipId,
    reason: 'Checking what a Member sees on Approvals after “who may approve” was set back to any member.',
    started_at: build.at(-hours(2)),
    ends_at: build.at(-hours(1.5)),
    ended_at: build.at(-hours(1.7)),
    how_ended: 'by_hand',
  });
  for (const [ago, support_step, subject] of [
    [2, 'started', ''],
    [1.9, 'screen_opened', 'Approvals'],
    [1.7, 'ended', ''],
  ] as const)
    await buildAccessEntry(build, {
      org_id,
      at: build.at(-hours(ago)),
      kind: 'support_session',
      caller_kind: 'support',
      person_name: 'Noor Karim',
      support_session_id: session.id,
      support_step,
      subject,
      ...(support_step === 'screen_opened' ? { operation: 'approval.list' } : {}),
    });
};
export default fill;
