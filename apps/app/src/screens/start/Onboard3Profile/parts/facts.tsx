/** Proposed facts table with keep toggle and reject for Onboard3Profile (18a §7.4). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Checkbox, Col, Empty, Mono, Table } from '@superseo/ui';

const { useAct, useGo } = screenHooks('Onboard3Profile');

type FactPage = DataOf<'main', 'fact.list'>;

export function FactsCard({
  productKey,
  facts,
  excludedIds,
  onToggleFact,
}: {
  productKey: string;
  facts: ReadPages<FactPage>;
  excludedIds: ReadonlySet<string>;
  onToggleFact: (id: string) => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const reject = useAct('fact.reject', {
    refresh: ['fact.list', 'product.profile_get'],
  });
  const profileWay = go.way('ProductProfile', { product: productKey });

  return (
    <Card
      title={t('onboard3Profile.facts.title')}
      level={2}
      note={t('onboard3Profile.facts.note')}
      body="flush"
      actions={
        <Button
          label={t('onboard3Profile.all_facts')}
          size="small"
          kind="ghost"
          iconEnd="right"
          {...profileWay}
        />
      }
      footer={t('onboard3Profile.facts.footer')}
    >
      <ActAnswer
        act={reject}
        label={t('onboard3Profile.facts.reject')}
        done={t('onboard3Profile.facts.rejected_ok')}
      />
      <ListReading
        read={facts}
        empty={
          <Col pad={16}>
            <Empty icon="doc">{t('onboard3Profile.facts.empty')}</Empty>
          </Col>
        }
      >
        {(items) => (
          <Table
            label={t('onboard3Profile.facts.title')}
            rows={items}
            keyOf={(fact) => fact.id}
            anchorOf={(fact) => `fact-row-${fact.id}`}
            minWidth={640}
            columns={[
              {
                key: 'statement',
                head: t('onboard3Profile.facts.col.fact'),
                share: 4,
                cell: (fact) => fact.statement,
              },
              {
                key: 'source',
                head: t('onboard3Profile.facts.col.source'),
                share: 2.5,
                text: (fact) => fact.source.place ?? fact.source.url ?? '',
                cell: (fact) => <Mono size="small">{fact.source.place ?? fact.source.url ?? '–'}</Mono>,
              },
              {
                key: 'keep',
                head: t('onboard3Profile.facts.col.keep'),
                share: 0.55,
                numeric: true,
                text: (fact) =>
                  t(
                    excludedIds.has(fact.id)
                      ? 'onboard3Profile.facts.keep_no'
                      : 'onboard3Profile.facts.keep_yes',
                  ),
                cell: (fact) => (
                  <Checkbox
                    bare
                    label={t('onboard3Profile.facts.keep_one', { statement: fact.statement })}
                    checked={!excludedIds.has(fact.id)}
                    onChange={() => onToggleFact(fact.id)}
                  />
                ),
              },
              {
                key: 'reject',
                head: t('onboard3Profile.facts.col.reject'),
                share: 0.75,
                numeric: true,
                quiet: true,
                cell: (fact) => (
                  <ActButton
                    act={reject}
                    input={{ fact_id: fact.id, reason: t('onboard3Profile.facts.reject_reason') }}
                    label={t('onboard3Profile.facts.reject')}
                    name={t('onboard3Profile.facts.reject_one', { statement: fact.statement })}
                    size="small"
                    kind="ghost"
                    elsewhere
                  />
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
