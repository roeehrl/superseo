/** Proposed facts table with keep toggle and reject for Onboard3Profile (18a §7.4). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Checkbox, Col, Empty, Mono, Table, Text } from '@superseo/ui';
import { isTerseFactText, stripMarkdownCodeTicks } from './format.ts';

const { useAct, useGo } = screenHooks('Onboard3Profile');

type FactPage = DataOf<'main', 'fact.list'>;

export function FactsCard({
  productKey,
  facts,
  sourceNames,
  excludedIds,
  onToggleFact,
}: {
  productKey: string;
  facts: ReadPages<FactPage>;
  sourceNames: ReadonlyMap<string, string>;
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
                text: (fact) => stripMarkdownCodeTicks(fact.statement),
                cell: (fact) => {
                  const display = stripMarkdownCodeTicks(fact.statement);
                  const sourceName =
                    fact.source.source_id !== null ? sourceNames.get(fact.source.source_id) : undefined;
                  const contextSource = fact.source.place ?? sourceName ?? fact.source.url;
                  if (!isTerseFactText(display)) return display;
                  return (
                    <Col gap={2}>
                      <Text size="tiny" tone="faint">
                        {contextSource !== null && contextSource !== undefined
                          ? t('onboard3Profile.facts.short_header_from', { source: contextSource })
                          : t('onboard3Profile.facts.short_header')}
                      </Text>
                      <Text>{display}</Text>
                    </Col>
                  );
                },
              },
              {
                key: 'source',
                head: t('onboard3Profile.facts.col.source'),
                share: 2.5,
                text: (fact) => {
                  const sourceName =
                    fact.source.source_id !== null ? sourceNames.get(fact.source.source_id) : undefined;
                  const place = fact.source.place;
                  if (place !== null && isTerseFactText(place) && sourceName && sourceName !== place) {
                    return `${sourceName} · ${place}`;
                  }
                  return place ?? sourceName ?? fact.source.url ?? '';
                },
                cell: (fact) => {
                  const sourceName =
                    fact.source.source_id !== null ? sourceNames.get(fact.source.source_id) : undefined;
                  const place = fact.source.place;
                  const display =
                    place !== null && isTerseFactText(place) && sourceName && sourceName !== place
                      ? `${sourceName} · ${place}`
                      : (place ?? sourceName ?? fact.source.url ?? '–');
                  return <Mono size="small">{display}</Mono>;
                },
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
