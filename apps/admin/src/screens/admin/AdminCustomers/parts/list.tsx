/** The organizations, each with its plan, its state, what its models cost today and its health. Never content. */
import { observabilityWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { SourceMark } from '@superseo/screens/records';
import {
  Avatar,
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Link,
  Progress,
  Row,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import {
  type Customer,
  type CustomerList,
  dot,
  type Plan,
  signWords,
  stateColours,
  stateWords,
} from './customer.ts';

const { useParams, useGo } = screenHooks('AdminCustomers');

const any = 'any';

export function Health({ customer }: { customer: Pick<Customer, 'health'> }) {
  const { t } = useWords();
  const { state, signs } = customer.health;
  return state === 'ok' ? (
    <Text size="small" tone="dim">
      {t('adminCustomers.health.ok')}
    </Text>
  ) : (
    <Col gap={4}>
      {signs.map(({ sign, count }) => (
        <Text key={sign} size="small" tone="watch">
          {t(signWords[sign], { count })}
        </Text>
      ))}
    </Col>
  );
}

function Filters({ plans }: { plans: readonly Plan[] }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [params, setParams] = useParams();
  const known = plans.map(({ key, name }) => ({ value: key, label: name }));
  const { plan, state } = params;
  return (
    <Row wrap gap={12} align="end">
      <Field label={t('adminCustomers.list.plan')}>
        <Select
          options={[
            { value: any, label: t('adminCustomers.list.any_plan') },
            ...known,
            ...(plan === null || known.some(({ value }) => value === plan)
              ? []
              : [{ value: plan, label: plan }]),
          ]}
          value={plan ?? any}
          onChange={(next) => setParams({ plan: next === any ? null : next })}
          closeLabel={words('answer.close')}
          anchor="filter-plan"
        />
      </Field>
      <Field label={t('adminCustomers.list.state')}>
        <Select
          options={[
            { value: any, label: t('adminCustomers.list.any_state') },
            { value: 'active', label: t('adminCustomers.state.active') },
            { value: 'suspended', label: t('adminCustomers.state.suspended') },
          ]}
          value={state ?? any}
          onChange={(next) => setParams({ state: next === any ? null : next })}
          closeLabel={words('answer.close')}
          anchor="filter-state"
        />
      </Field>
    </Row>
  );
}

function Spend({ spend }: { spend: Customer['model_spend_today'] }) {
  const { t, format } = useWords();
  const { spent_micros, budget_micros, limit_micros } = spend;
  const most = budget_micros ?? limit_micros;
  const said =
    most === null
      ? format.money(spent_micros)
      : t('adminCustomers.list.of', { used: format.money(spent_micros), limit: format.money(most) });
  return (
    <Col gap={4}>
      <Text size="control">{said}</Text>
      {most === null || most === 0 ? null : (
        <Progress
          label={t('adminCustomers.list.spend')}
          share={spent_micros / most}
          value={said}
          state={spent_micros >= most ? 'foul' : 'plain'}
        />
      )}
    </Col>
  );
}

function People({ people }: { people: Customer['people'] }) {
  const { t } = useWords();
  return (
    <Row gap={4} wrap>
      {people.first.map(({ membership_id, name }) => (
        <Avatar key={membership_id} name={name} size="small" />
      ))}
      <Text size="small" tone="dim">
        {t('adminCustomers.list.people_count', { count: people.count })}
      </Text>
    </Row>
  );
}

export function Organizations({
  list,
  plans,
  selected,
}: {
  list: ReadPages<CustomerList>;
  plans: readonly Plan[];
  selected: string | null;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const [params] = useParams();
  const totals = list.beside?.totals;
  const isFiltered = params.plan !== null || params.state !== null;
  return (
    <Card
      title={t('adminCustomers.list.title')}
      level={2}
      body="flush"
      note={
        totals === undefined
          ? undefined
          : [
              t('adminCustomers.list.count', { count: totals.organizations }),
              t('adminCustomers.list.suspended', { count: totals.suspended }),
              t('adminCustomers.list.invited', { count: totals.owner_invitations }),
            ].join(dot)
      }
      anchor="organizations"
      footer={
        <Stack gap={4}>
          <Text size="small" tone="dim">
            {t('adminCustomers.list.foot')}
          </Text>
          {list.beside == null ? null : (
            <SourceMark
              from={[
                {
                  source: t('adminCustomers.list.source', { at: format.dateTime(list.beside.read_at) }),
                  through: null,
                },
              ]}
            />
          )}
        </Stack>
      }
    >
      <Stack gap={0}>
        <Col pad={16}>
          <Filters plans={plans} />
        </Col>
        <ListReading
          read={list}
          empty={
            <Empty icon="building" anchor="no-organizations">
              {t(isFiltered ? 'adminCustomers.list.none_here' : 'adminCustomers.list.none')}
            </Empty>
          }
        >
          {(customers) => (
            <Table
              label={t('adminCustomers.list.title')}
              rows={customers}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `org-${id}`}
              selected={selected ?? undefined}
              minWidth={1020}
              columns={[
                {
                  key: 'name',
                  head: t('adminCustomers.list.organization'),
                  share: 1.6,
                  text: ({ name }) => name,
                  cell: ({ id, name, created_at, requests_waiting }) => (
                    <Col gap={2}>
                      <Link href={go.to('AdminCustomers', { org: id })} weight={600}>
                        {name}
                      </Link>
                      <Text size="small" tone="dim">
                        {t('adminCustomers.list.since', { at: format.date(created_at) })}
                      </Text>
                      {requests_waiting === 0 ? null : (
                        <Chip state="magenta">
                          {t('adminCustomers.list.requests', { count: requests_waiting })}
                        </Chip>
                      )}
                    </Col>
                  ),
                },
                {
                  key: 'plan',
                  head: t('adminCustomers.list.plan'),
                  cell: ({ plan }) => plan.name,
                },
                {
                  key: 'people',
                  head: t('adminCustomers.list.people'),
                  share: 1.2,
                  text: ({ people }) => String(people.count),
                  cell: ({ people }) => <People people={people} />,
                },
                {
                  key: 'products',
                  head: t('adminCustomers.list.products'),
                  cell: ({ products: { count, limit } }) =>
                    limit === null
                      ? format.number(count)
                      : t('adminCustomers.list.of', {
                          used: format.number(count),
                          limit: format.number(limit),
                        }),
                },
                {
                  key: 'spend',
                  head: t('adminCustomers.list.spend'),
                  share: 1.4,
                  text: ({ model_spend_today }) => format.money(model_spend_today.spent_micros),
                  cell: ({ model_spend_today }) => <Spend spend={model_spend_today} />,
                },
                {
                  key: 'ceiling',
                  head: t('adminCustomers.level.ceiling'),
                  cell: ({ ceiling }) => observabilityWord(locale, ceiling),
                },
                {
                  key: 'runners',
                  head: t('adminCustomers.list.runners'),
                  cell: ({ runners }) =>
                    runners.enrolled === 0
                      ? t('adminCustomers.list.no_runner')
                      : t('adminCustomers.list.online', { online: runners.online, all: runners.enrolled }),
                },
                {
                  key: 'state',
                  head: t('adminCustomers.list.state'),
                  share: 1.6,
                  text: ({ state }) => t(stateWords[state]),
                  cell: (customer) => (
                    <Col gap={4}>
                      <Chip state={stateColours[customer.state]}>{t(stateWords[customer.state])}</Chip>
                      <Health customer={customer} />
                      {customer.state === 'suspended' ? (
                        <Link href={go.to('AdminAbuse', { org: customer.id })} size="small">
                          {t('adminCustomers.list.why')}
                        </Link>
                      ) : null}
                    </Col>
                  ),
                },
                {
                  key: 'open',
                  head: t('adminCustomers.list.open'),
                  quiet: true,
                  share: 0.85,
                  text: () => '',
                  cell: ({ id, name }) => (
                    <Button
                      label={t('adminCustomers.list.open')}
                      name={t('adminCustomers.list.open_one', { name })}
                      size="small"
                      iconEnd="right"
                      href={go.to('AdminCustomers', { org: id })}
                    />
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}
