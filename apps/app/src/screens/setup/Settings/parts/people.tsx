/** People, invitations and the role matrix from the registry. Chapter 18b section 3.4. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Avatar,
  Card,
  Checkbox,
  Chip,
  Col,
  Field,
  Input,
  Note,
  Row,
  Select,
  Stack,
  Table,
  Tag,
  Text,
  Waiting,
} from '@superseo/ui';
import { useState } from 'react';

const { useReadPages, useAct, useForm } = screenHooks('Settings');

export type Member = DataOf<'main', 'member.list'>['items'][number];
type Invitation = DataOf<'main', 'member.list'>['invitations'][number];
type Role = Member['role'];

const roleOrder: readonly Role[] = ['owner', 'admin', 'member', 'viewer'];
const roleWordKeys = {
  owner: 'settings.people.role.owner',
  admin: 'settings.people.role.admin',
  member: 'settings.people.role.member',
  viewer: 'settings.people.role.viewer',
} as const satisfies Record<Role, string>;

const approvesWordKeys = {
  everything: 'settings.people.approves.everything',
  own_accounts: 'settings.people.approves.own_accounts',
  nothing: 'settings.people.approves.nothing',
} as const satisfies Record<Member['approves'], string>;

const signInWordKeys = {
  google: 'settings.people.sign_in.google',
  email_link: 'settings.people.sign_in.email_link',
} as const satisfies Record<Member['signs_in_with'], string>;

export function PeopleSection({
  loginsCount,
  includeRemoved,
  onIncludeRemoved,
}: {
  loginsCount: number | null;
  includeRemoved: boolean;
  onIncludeRemoved: (value: boolean) => void;
}) {
  const { t, format } = useWords();
  const list = useReadPages(
    'member.list',
    { include_removed: includeRemoved, limit: 100 },
    { events: ['member.*'], idOf: (row) => row.membership_id },
  );
  const areAll = useEveryPage(list);
  const roleWhy = useWhyNot('member.role_set');
  const roleAct = useAct('member.role_set', {
    refresh: ['member.list', 'settings.get', 'standing.list'],
    onDone: (data) => {
      const base =
        data.standing_approvals_paused > 0
          ? t('settings.people.role.paused_standing', { count: data.standing_approvals_paused })
          : t('settings.people.role.changed');
      setRoleDone(data.was_backup_person ? `${base} ${t('settings.people.role.was_backup')}` : base);
    },
  });
  const removeAct = useAct('member.remove', {
    refresh: ['member.list', 'settings.get', 'standing.list'],
    onDone: (data) => {
      const base = t('settings.people.removed_done', { name: data.name });
      const details =
        data.logins_ended > 0 || data.tokens_ended > 0
          ? ` ${t('settings.people.remove_details', { logins: data.logins_ended, tokens: data.tokens_ended })}`
          : '';
      setRemovedDone(`${base}${details}`);
    },
  });
  const resendAct = useAct('member.invite_resend', { refresh: ['member.list'] });
  const cancelAct = useAct('member.invite_cancel', { refresh: ['member.list'] });
  const inviteForm = useForm('member.invite', {
    initial: { email: '', role: 'member' as Role },
    refresh: ['member.list'],
    onDone: () => inviteForm.reset(),
  });

  const members = list.items;
  const activeMembers = members.filter((member) => member.state === 'active');
  const ownerCount = activeMembers.filter((member) => member.role === 'owner').length;
  const invitations: readonly Invitation[] = list.beside?.invitations ?? [];
  const roleOptions = roleOrder.map((role) => ({ value: role, label: t(roleWordKeys[role]) }));

  const [roleDone, setRoleDone] = useState<string | undefined>(undefined);
  const [removedDone, setRemovedDone] = useState<string | undefined>(undefined);

  const eyebrow = areAll
    ? t('settings.people.eyebrow', {
        members: t('settings.people.count', { count: activeMembers.length }),
        invitations:
          invitations.length === 0
            ? t('settings.people.invitations.none')
            : t('settings.people.invitations.count', { count: invitations.length }),
        logins: t('settings.people.logins.count', { count: loginsCount ?? 0 }),
      })
    : undefined;

  return (
    <Card
      level={2}
      title={t('settings.section.people')}
      note={eyebrow}
      anchor="people-card"
      actions={
        <Checkbox
          label={t('settings.people.include_removed')}
          checked={includeRemoved}
          onChange={onIncludeRemoved}
          anchor="include-removed"
        />
      }
      footer={
        <Text size="small" tone="dim">
          {t('settings.people.foot')}
        </Text>
      }
    >
      <Stack gap={16}>
        <ActAnswer act={roleAct} label={t('settings.people.col.role')} done={roleDone} />
        <ActAnswer act={removeAct} label={t('settings.people.remove')} done={removedDone} />
        <ActAnswer act={resendAct} label={t('settings.people.resend')} done={t('settings.people.resent')} />
        <ActAnswer
          act={cancelAct}
          label={t('settings.people.cancel')}
          done={t('settings.people.cancelled')}
        />

        <ListReading read={list} empty={<Text tone="dim">{t('settings.people.empty')}</Text>}>
          {(items) => (
            <Stack gap={12}>
              <Table
                label={t('settings.section.people')}
                rows={items}
                keyOf={(row) => row.membership_id}
                anchorOf={(row) => `member-${row.membership_id}`}
                columns={[
                  {
                    key: 'person',
                    head: t('settings.people.col.person'),
                    share: 2.2,
                    cell: (row) => (
                      <Row gap={12} align="center">
                        <Avatar name={row.name} size="large" />
                        <Col gap={2}>
                          <Row gap={8} wrap>
                            <Text weight={600}>{row.name}</Text>
                            {row.is_you ? <Tag>{t('settings.people.you')}</Tag> : null}
                            {row.state === 'removed' ? <Tag>{t('settings.people.removed')}</Tag> : null}
                            {row.is_disabled ? (
                              <Chip state="foul">{t('settings.people.disabled')}</Chip>
                            ) : null}
                          </Row>
                          <Text size="small" tone="faint" face="mono">
                            {row.email}
                          </Text>
                        </Col>
                      </Row>
                    ),
                  },
                  {
                    key: 'role',
                    head: t('settings.people.col.role'),
                    share: 1.2,
                    cell: (row) => {
                      const isLastOwner = row.role === 'owner' && ownerCount <= 1;
                      if (row.state === 'removed' || isLastOwner || roleWhy !== null) {
                        return (
                          <Col gap={2}>
                            <Tag>{t(roleWordKeys[row.role])}</Tag>
                            {isLastOwner && row.state === 'active' ? (
                              <Text size="tiny" tone="faint">
                                {t('settings.people.one_owner')}
                              </Text>
                            ) : null}
                          </Col>
                        );
                      }
                      return (
                        <Select<Role>
                          label={t('settings.people.role.change_label', { name: row.name })}
                          closeLabel={t('answer.close')}
                          value={row.role}
                          options={roleOptions}
                          anchor={`role-${row.membership_id}`}
                          onChange={(next) => {
                            if (next === row.role) return;
                            setRoleDone(undefined);
                            void roleAct.act({ membership_id: row.membership_id, role: next });
                          }}
                        />
                      );
                    },
                  },
                  {
                    key: 'approves',
                    head: t('settings.people.col.approves'),
                    share: 1.2,
                    cell: (row) => (
                      <Text size="small" tone={row.approves === 'nothing' ? 'faint' : 'ink'}>
                        {t(approvesWordKeys[row.approves])}
                      </Text>
                    ),
                  },
                  {
                    key: 'sign_in',
                    head: t('settings.people.col.sign_in'),
                    share: 1,
                    cell: (row) => <Text size="small">{t(signInWordKeys[row.signs_in_with])}</Text>,
                  },
                  {
                    key: 'last',
                    head: t('settings.people.col.last'),
                    share: 1.2,
                    cell: (row) => (
                      <Text size="small" face="mono" tone={row.last_active_at === null ? 'faint' : 'ink'}>
                        {row.last_active_at === null
                          ? t('settings.people.last.never')
                          : format.dateTime(row.last_active_at)}
                      </Text>
                    ),
                  },
                  {
                    key: 'action',
                    head: t('settings.people.col.action'),
                    share: 1,
                    quiet: true,
                    cell: (row) => {
                      const isLastOwner = row.role === 'owner' && ownerCount <= 1;
                      if (row.state === 'removed') return null;
                      return (
                        <ActButton
                          act={removeAct}
                          input={{ membership_id: row.membership_id }}
                          label={t('settings.people.remove_one', { name: row.name })}
                          size="small"
                          kind="ghost"
                          anchor={`remove-${row.membership_id}`}
                          elsewhere
                          disabled={isLastOwner}
                          reason={isLastOwner ? t('settings.people.role.last_owner') : undefined}
                        />
                      );
                    },
                  },
                ]}
              />

              {invitations.length === 0 ? null : (
                <Stack gap={8}>
                  {invitations.map((inv) => (
                    <Row key={inv.id} justify="spread" wrap gap={12} anchor={`invitation-${inv.id}`}>
                      <Col gap={2}>
                        <Row gap={8} wrap>
                          <Text size="small" face="mono" weight={600}>
                            {inv.email}
                          </Text>
                          <Tag>{t(roleWordKeys[inv.role])}</Tag>
                          <Chip state="watch">{t('settings.people.invitation_open')}</Chip>
                        </Row>
                        <Text size="tiny" tone="faint">
                          {inv.invited_by === null
                            ? t('settings.people.invited_on', { day: format.day(inv.sent_at) })
                            : t('settings.people.invited_by', {
                                name: inv.invited_by.name,
                                day: format.day(inv.sent_at),
                              })}
                          {' · '}
                          {t('settings.people.expires', { day: format.day(inv.expires_at) })}
                        </Text>
                      </Col>
                      <Row gap={8}>
                        <ActButton
                          act={resendAct}
                          input={{ invitation_id: inv.id }}
                          label={t('settings.people.resend_one', { email: inv.email })}
                          size="small"
                          anchor={`resend-${inv.id}`}
                          elsewhere
                        />
                        <ActButton
                          act={cancelAct}
                          input={{ invitation_id: inv.id }}
                          label={t('settings.people.cancel_one', { email: inv.email })}
                          size="small"
                          kind="ghost"
                          anchor={`cancel-invite-${inv.id}`}
                          elsewhere
                        />
                      </Row>
                    </Row>
                  ))}
                </Stack>
              )}
            </Stack>
          )}
        </ListReading>

        <Row align="end" wrap gap={12} anchor="invite-form">
          <Field label={t('settings.people.invite.email')} error={inviteForm.field('email').error}>
            <Input
              value={inviteForm.values.email ?? ''}
              onChange={(value) => inviteForm.set({ email: value })}
              placeholder={t('settings.people.invite.email_placeholder')}
              anchor="invite-email"
              maxLength={254}
            />
          </Field>
          <Field label={t('settings.people.invite.role')} error={inviteForm.field('role').error}>
            <Select
              label={t('settings.people.invite.role')}
              closeLabel={t('answer.close')}
              value={inviteForm.values.role ?? 'member'}
              options={roleOptions}
              onChange={(value) => inviteForm.set({ role: value })}
              anchor="invite-role"
            />
          </Field>
          <ActButton
            form={inviteForm}
            label={t('settings.people.invite.send')}
            icon="send"
            kind="ink"
            anchor="invite-send"
            done={t('settings.people.invite.sent')}
          />
        </Row>
        <Text size="small" tone="faint">
          {t('settings.people.invite.hint')}
        </Text>
      </Stack>
    </Card>
  );
}

export function RoleMatrixCard() {
  const { t, format } = useWords();
  const read = useReadPages('mcp.operation_list', { limit: 200 }, { events: [], idOf: (row) => row.name });
  const areAll = useEveryPage(read);

  return (
    <Card
      level={2}
      title={t('settings.roles.title')}
      note={t('settings.roles.sub')}
      anchor="role-matrix"
      footer={
        areAll ? (
          <Text size="small" tone="dim">
            {t('settings.roles.foot', { count: read.items.length })}
          </Text>
        ) : undefined
      }
    >
      <ListReading read={read} empty={<Text tone="dim">{t('settings.roles.empty')}</Text>}>
        {() => {
          const lines = read.items;
          if (!areAll && read.moreFault === null) {
            return <Waiting label={t('settings.roles.loading_all', { count: lines.length })} />;
          }
          if (lines.length === 0) return <Text tone="dim">{t('settings.roles.empty')}</Text>;
          const groups = [
            {
              key: 'READ',
              label: t('settings.roles.group.read', { effect: 'READ' }),
              rows: lines.filter((line) => line.effect === 'READ'),
            },
            {
              key: 'WRITE',
              label: t('settings.roles.group.write', { effect: 'WRITE' }),
              rows: lines.filter((line) => line.effect === 'WRITE'),
            },
            {
              key: 'DANGER',
              label: t('settings.roles.group.danger', { effect: 'DANGER' }),
              rows: lines.filter((line) => line.effect === 'DANGER'),
            },
            {
              key: 'never',
              label: t('settings.roles.group.never'),
              rows: lines.filter((line) => line.agents === 'never'),
            },
          ];
          const minRole = (rows: typeof lines, role: Role) => {
            const rank: Record<string, number> = { signed_in: 0, viewer: 0, member: 1, admin: 2, owner: 3 };
            return rows.filter((line) => (rank[line.role] ?? 4) <= (rank[role] ?? 0)).length;
          };
          return (
            <Stack gap={12}>
              {!areAll ? (
                <Note
                  state="watch"
                  title={t('settings.roles.partial', { count: lines.length })}
                  anchor="role-matrix-partial"
                />
              ) : null}
              <Table
                label={t('settings.roles.title')}
                rows={groups.map((group) => ({
                  key: group.key,
                  label: group.label,
                  total: format.number(group.rows.length),
                  owner: format.number(minRole(group.rows, 'owner')),
                  admin: format.number(minRole(group.rows, 'admin')),
                  member: format.number(minRole(group.rows, 'member')),
                  viewer: format.number(minRole(group.rows, 'viewer')),
                }))}
                keyOf={(row) => row.key}
                columns={[
                  { key: 'label', head: t('settings.roles.col.kind'), share: 2.2, cell: (row) => row.label },
                  {
                    key: 'total',
                    head: t('settings.roles.col.count'),
                    numeric: true,
                    cell: (row) => row.total,
                  },
                  {
                    key: 'owner',
                    head: t('settings.roles.col.owner'),
                    numeric: true,
                    cell: (row) => row.owner,
                  },
                  {
                    key: 'admin',
                    head: t('settings.roles.col.admin'),
                    numeric: true,
                    cell: (row) => row.admin,
                  },
                  {
                    key: 'member',
                    head: t('settings.roles.col.member'),
                    numeric: true,
                    cell: (row) => row.member,
                  },
                  {
                    key: 'viewer',
                    head: t('settings.roles.col.viewer'),
                    numeric: true,
                    cell: (row) => row.viewer,
                  },
                ]}
              />
            </Stack>
          );
        }}
      </ListReading>
    </Card>
  );
}
