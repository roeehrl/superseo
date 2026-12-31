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
  if (/app store|google play|play store|extension store|\bstore\./.test(hay)) return 'stores';
  if (
    /\b(?:show hn|hacker news|reddit|r\/|lobsters|alternativeto|product hunt|dev\.to|linkedin|x and|oss\.social|oss\.show_hn|oss\.article)\b/.test(
      hay,
    )
  )
    return 'communities';
  if (
    /\b(?:analytics|search console|webmaster|sources of numbers|collectors|tagged link|utm|base\.collect)\b/.test(
      hay,
    )
  )
    return 'measure';
  if (
    /\b(?:awesome|scorecard|homebrew|tap|starter issue|github|repository|release|releases|open source|oss\.)\b/.test(
      hay,
    )
  )
    return 'oss';
  if (
    /\b(?:claude|mcp|llms\.txt|ai answer|assistant director|prompt panel|base\.panel|base\.answers)\b/.test(
      hay,
    )
  )
    return 'answers';
  if (/\b(?:press|outreach|pitch|journalist|email)\b/.test(hay)) return 'outreach';
  if (/\b(?:survey|interview|heard of the product|never-say|base\.heard)\b/.test(hay)) return 'knowledge';
  return 'search';
}

const playbookLabels: Readonly<Record<string, string>> = {
  'base.collect': 'Measurement setup',
  'base.site': 'Site technical baseline',
  'base.heard': 'In-app attribution',
  'base.panel': 'AI prompt panel',
  'base.answers': 'AI answers check',
  'oss.collect': 'Repository traffic tracking',
  'oss.scorecard': 'OpenSSF Scorecard',
  'oss.releases': 'Release cadence',
  'oss.article': 'release article',
  'oss.show_hn': 'Show HN launch',
  'oss.packages': 'package-manager listing',
  'oss.social': 'release social post',
};

export function humanizeLeftOutText(text: string): string {
  return text
    .replace(/\s*\((?:base|oss|desk|store|app|saas|api|ext|game|cli|ai)\.[a-z0-9_]+\)/gi, '')
    .replace(/\b(base|oss|desk|store)\.([a-z0-9_]+)\b/gi, (match, _prefix: string, slug: string) => {
      const mapped = playbookLabels[match.toLowerCase()];
      return mapped ?? slug.replaceAll('_', ' ');
    })
    .replace(/\s*\((?:see\s+)?questions?\s+[0-9a-f]{8}-[0-9a-f-]{27}\)/gi, '')
    .replace(/\s*\((?:see\s+)?claims?\s+\d+(?:\s*(?:,|and)\s*\d+)*\)/gi, '')
    .replace(/\bquestions?\s+[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, 'your profile answer')
    .replace(/\bheld_by\s+too_young\b/gi, 'on a new-account age hold')
    .replace(/\bheld_by\b/gi, 'held by')
    .replace(/\btoo_young\b/gi, 'account too new')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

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
              const cleanWhat = mode === 'power' ? tactic.what : humanizeLeftOutText(tactic.what);
              const cleanWhy = mode === 'power' ? tactic.why : humanizeLeftOutText(tactic.why);
              return (
                <ListRow
                  key={tactic.what}
                  anchor={`left-out-${index + 1}`}
                  top
                  last={index === leftOut.length - 1}
                  lead={<Dot state="plain" />}
                  title={cleanWhat}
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
                          title: cleanWhat,
                          detail: cleanWhy,
                          surface,
                          reasoning: t('onboard4Plan.left_out.reasoning', { why: cleanWhy }),
                          confidence: 'medium',
                        }}
                        label={t('onboard4Plan.left_out.add_anyway')}
                        name={t('onboard4Plan.left_out.add_anyway_one', { what: cleanWhat })}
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
