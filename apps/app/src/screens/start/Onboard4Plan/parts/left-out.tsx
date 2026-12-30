/** Left-out tactics and automatic-decision summary for Onboard4Plan (18a §7.5). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { usePreferences } from '@superseo/screens/session';
import { Card, Col, Dot, Empty, List, ListRow, Row, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useAct } = screenHooks('Onboard4Plan');

type LeftOut = DataOf<'main', 'plan.get'>['left_out'][number];
type DecisionsPage = DataOf<'main', 'decision.list'>;
type Surface = DataOf<'main', 'plan.get'>['items'][number]['surface'];

const surfaceOptions = [
  { value: 'search', key: 'onboard4Plan.surface.search' },
  { value: 'answers', key: 'onboard4Plan.surface.answers' },
  { value: 'stores', key: 'onboard4Plan.surface.stores' },
  { value: 'oss', key: 'onboard4Plan.surface.oss' },
  { value: 'communities', key: 'onboard4Plan.surface.communities' },
  { value: 'outreach', key: 'onboard4Plan.surface.outreach' },
  { value: 'measure', key: 'onboard4Plan.surface.measure' },
  { value: 'knowledge', key: 'onboard4Plan.surface.knowledge' },
] as const satisfies readonly { value: Surface; key: string }[];

function inferSurface(what: string, why: string): Surface {
  const hay = `${what} ${why}`.toLowerCase();
  if (/app store|google play|play store|extension store/.test(hay)) return 'stores';
  if (
    /\b(?:show hn|hacker news|reddit|r\/|lobsters|alternativeto|product hunt|dev\.to|linkedin|x and)\b/.test(
      hay,
    )
  )
    return 'communities';
  if (/\b(?:awesome|scorecard|homebrew|tap|starter issue|github|release|open source)\b/.test(hay))
    return 'oss';
  if (/\b(?:claude|mcp|llms\.txt|ai answer|assistant director)\b/.test(hay)) return 'answers';
  if (/\b(?:press|outreach|pitch|journalist|email)\b/.test(hay)) return 'outreach';
  if (/\b(?:survey|interview|users|never-say)\b/.test(hay)) return 'knowledge';
  return 'search';
}

const stripRawPlaybookSuffix = (text: string): string =>
  text
    .replace(/\s*\([a-z0-9_]+\.[a-z0-9_]+\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

export function LeftOutAndDefaults({
  productId,
  leftOut,
  decisionsRead,
}: {
  productId: string;
  leftOut: readonly LeftOut[];
  decisionsRead: ReadPages<DecisionsPage>;
}) {
  const { t } = useWords();
  const { mode } = usePreferences();
  const [chosenSurfaces, setChosenSurfaces] = useState<Readonly<Record<string, Surface>>>({});
  const propose = useAct('plan.item_propose', { refresh: ['plan.get', 'decision.list'] });
  const beside = decisionsRead.state === 'ready' ? decisionsRead.beside : null;

  return (
    <Stack gap={16}>
      <Card
        title={t('onboard4Plan.defaults.title')}
        level={2}
        note={
          beside !== null ? t('onboard4Plan.defaults.note', { hours: beside.default_wait_hours }) : undefined
        }
      >
        <ListReading
          read={decisionsRead}
          empty={
            <Stack gap={8}>
              <Text size="small" tone="dim">
                {t('onboard4Plan.defaults.summary', {
                  hours: beside?.default_wait_hours ?? 24,
                })}
              </Text>
              {beside !== null ? (
                <Text weight={600} size="small">
                  {t('onboard4Plan.defaults.counts', {
                    waiting: beside.waiting,
                    defaulted: beside.decided_by_default,
                  })}
                </Text>
              ) : (
                <Text size="small" tone="faint">
                  {t('onboard4Plan.defaults.empty')}
                </Text>
              )}
            </Stack>
          }
        >
          {() => (
            <Stack gap={8}>
              <Text size="small" tone="dim">
                {t('onboard4Plan.defaults.summary', {
                  hours: beside?.default_wait_hours ?? 24,
                })}
              </Text>
              {beside !== null ? (
                <Text weight={600} size="small">
                  {t('onboard4Plan.defaults.counts', {
                    waiting: beside.waiting,
                    defaulted: beside.decided_by_default,
                  })}
                </Text>
              ) : (
                <Text size="small" tone="faint">
                  {t('onboard4Plan.defaults.empty')}
                </Text>
              )}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card
        title={t('onboard4Plan.left_out.title')}
        level={2}
        note={t('onboard4Plan.left_out.note')}
        body="flush"
      >
        <ActAnswer
          act={propose}
          label={t('onboard4Plan.left_out.add_anyway')}
          done={t('onboard4Plan.left_out.added_ok')}
        />
        {leftOut.length === 0 ? (
          <Col pad={16}>
            <Empty>{t('onboard4Plan.left_out.empty')}</Empty>
          </Col>
        ) : (
          <List label={t('onboard4Plan.left_out.title')}>
            {leftOut.map((tactic, index) => {
              const surface: Surface = chosenSurfaces[tactic.what] ?? inferSurface(tactic.what, tactic.why);
              const cleanWhy = mode === 'power' ? tactic.why : stripRawPlaybookSuffix(tactic.why);
              return (
                <ListRow
                  key={tactic.what}
                  anchor={`left-out-${index + 1}`}
                  top
                  last={index === leftOut.length - 1}
                  lead={<Dot state="plain" />}
                  title={tactic.what}
                  meta={cleanWhy}
                  trail={
                    <Row gap={8} wrap>
                      <Select
                        label={t('onboard4Plan.left_out.surface_label')}
                        anchor={`left-out-surface-${index + 1}`}
                        value={surface}
                        onChange={(next) => setChosenSurfaces((prev) => ({ ...prev, [tactic.what]: next }))}
                        closeLabel={t('onboard4Plan.left_out.close')}
                        options={surfaceOptions.map((opt) => ({
                          value: opt.value,
                          label: t(opt.key),
                        }))}
                      />
                      <ActButton
                        act={propose}
                        input={{
                          product_id: productId,
                          title: tactic.what,
                          detail: cleanWhy,
                          surface,
                          reasoning: t('onboard4Plan.left_out.reasoning', { why: cleanWhy }),
                          confidence: 'medium',
                        }}
                        label={t('onboard4Plan.left_out.add_anyway')}
                        name={t('onboard4Plan.left_out.add_anyway_one', { what: tactic.what })}
                        size="small"
                        elsewhere
                      />
                    </Row>
                  }
                />
              );
            })}
          </List>
        )}
      </Card>
    </Stack>
  );
}
