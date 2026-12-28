/** Read-only list of the platform team and admin roles. */
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Empty, Row, Table, Text } from '@superseo/ui';
import { adminRoleWords, staffStateWords } from './support.ts';

const { useReadPages } = screenHooks('AdminSupport');

export function TeamCard() {
  const { t, format } = useWords();
  const list = useReadPages('staff.list', { limit: 100 }, { events: [] });
  const roles = list.beside?.roles ?? [];

  return (
    <Card title={t('adminSupport.team.title')} note={t('adminSupport.team.sub')} level={2} body="flush">
      <ListReading read={list} empty={<Empty icon="people">{t('adminSupport.team.empty')}</Empty>}>
        {(members) => (
          <Col gap={12}>
            <Table
              label={t('adminSupport.team.title')}
              rows={members}
              keyOf={({ id }) => id}
              minWidth={680}
              columns={[
                {
                  key: 'person',
                  head: t('adminSupport.team.name'),
                  share: 1.6,
                  text: ({ name, email }) => name || email,
                  cell: (one) => (
                    <Col gap={2}>
                      <Row wrap gap={6}>
                        <Text weight={600}>{one.name || one.email}</Text>
                        {one.is_you ? <Chip state="sea">{t('adminSupport.team.you')}</Chip> : null}
                      </Row>
                      {one.name ? (
                        <Text size="small" tone="faint">
                          {one.email}
                        </Text>
                      ) : null}
                    </Col>
                  ),
                },
                {
                  key: 'role',
                  head: t('adminSupport.team.role'),
                  cell: ({ role }) => <Chip>{t(adminRoleWords[role])}</Chip>,
                },
                {
                  key: 'scope',
                  head: t('adminSupport.team.scope'),
                  share: 1.3,
                  cell: ({ scope }) =>
                    scope === null ? (
                      <Text size="small" tone="dim">
                        {t('adminSupport.team.scope_all')}
                      </Text>
                    ) : scope.organizations.length > 0 ? (
                      <Text size="small">{format.list(scope.organizations.map(({ name }) => name))}</Text>
                    ) : (
                      <Text size="small" tone="dim">
                        {t('adminSupport.team.scope_count', { count: scope.count })}
                      </Text>
                    ),
                },
                {
                  key: 'state',
                  head: t('adminSupport.team.state'),
                  cell: ({ state }) => (
                    <Chip state={state === 'active' ? 'fair' : state === 'invited' ? 'watch' : 'plain'}>
                      {t(staffStateWords[state])}
                    </Chip>
                  ),
                },
                {
                  key: 'last',
                  head: t('adminSupport.team.last_sign_in'),
                  cell: ({ last_sign_in_at }) => (
                    <Text size="small" tone="dim">
                      {last_sign_in_at === null
                        ? t('adminSupport.team.never')
                        : format.dateTime(last_sign_in_at)}
                    </Text>
                  ),
                },
              ]}
            />
            {roles.length === 0 ? null : (
              <Row>
                <Col gap={4}>
                  {roles.map((r) => (
                    <Text key={r.role} size="small" tone="faint">
                      {t('adminSupport.team.roles_note', {
                        role: t(adminRoleWords[r.role]),
                        may: r.may,
                        active: r.active,
                        invited: r.invited,
                      })}
                    </Text>
                  ))}
                </Col>
              </Row>
            )}
          </Col>
        )}
      </ListReading>
    </Card>
  );
}
