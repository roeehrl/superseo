/** Shared helpers and confidence ladder for Insights. Chapter 18a §12.3, §14 rows 11–12. */
import type { DataOf } from '@superseo/screens/define';
import { useWords } from '@superseo/screens/define';
import { Announce, Chip, Note, Row, Text, Way } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export type InsightRow = DataOf<'main', 'insight.list'>['items'][number];
export type InsightDetail = DataOf<'main', 'insight.get'>;
export type InsightState = InsightRow['state'];
export type InsightRung = NonNullable<InsightRow['rung']>;
export type InsightConfidence = InsightRow['confidence'];
export type RevisionRow = DataOf<'main', 'revision.list'>['items'][number];

export const insightStates = ['new', 'disputed', 'dismissed', 'acted', 'superseded'] as const;

export const insightStateWords = {
  new: 'insights.state.new',
  disputed: 'insights.state.disputed',
  dismissed: 'insights.state.dismissed',
  acted: 'insights.state.acted',
  superseded: 'insights.state.superseded',
} as const satisfies Record<InsightState, string>;

export const insightStateChip = {
  new: 'magenta',
  disputed: 'watch',
  dismissed: 'plain',
  acted: 'fair',
  superseded: 'plain',
} as const satisfies Record<InsightState, 'magenta' | 'watch' | 'plain' | 'fair'>;

export const confidenceWords = {
  fact: 'insights.confidence.fact',
  measured: 'insights.confidence.measured',
  likely: 'insights.confidence.likely',
  possible: 'insights.confidence.possible',
  too_few_to_tell: 'insights.confidence.too_few_to_tell',
} as const satisfies Record<InsightConfidence, string>;

export const rungWords = {
  Counted: 'insights.ladder.rung.Counted',
  Direction: 'insights.ladder.rung.Direction',
  Holds: 'insights.ladder.rung.Holds',
} as const satisfies Record<InsightRung, string>;

export const rungChipState = {
  Counted: 'plain',
  Direction: 'watch',
  Holds: 'fair',
} as const satisfies Record<InsightRung, 'plain' | 'watch' | 'fair'>;

export const surfaceWords = {
  search: 'insights.card.surface.search',
  answers: 'insights.card.surface.answers',
  stores: 'insights.card.surface.stores',
  oss: 'insights.card.surface.oss',
  communities: 'insights.card.surface.communities',
  outreach: 'insights.card.surface.outreach',
} as const;

export function surfaceWordKey(surface: string) {
  switch (surface) {
    case 'search':
      return surfaceWords.search;
    case 'answers':
      return surfaceWords.answers;
    case 'stores':
      return surfaceWords.stores;
    case 'oss':
      return surfaceWords.oss;
    case 'communities':
      return surfaceWords.communities;
    case 'outreach':
      return surfaceWords.outreach;
    default:
      return null;
  }
}

export const revisionStateWords = {
  proposed: 'insights.revision_state.proposed',
  in_discussion: 'insights.revision_state.in_discussion',
  accepted: 'insights.revision_state.accepted',
  applied: 'insights.revision_state.applied',
  rejected: 'insights.revision_state.rejected',
  expired: 'insights.revision_state.expired',
} as const;

export function revisionStateWordKey(state: string) {
  switch (state) {
    case 'proposed':
      return revisionStateWords.proposed;
    case 'in_discussion':
      return revisionStateWords.in_discussion;
    case 'accepted':
      return revisionStateWords.accepted;
    case 'applied':
      return revisionStateWords.applied;
    case 'rejected':
      return revisionStateWords.rejected;
    case 'expired':
      return revisionStateWords.expired;
    default:
      return revisionStateWords.proposed;
  }
}

export const kindWords = {
  change: 'insights.kind.change',
  no_change: 'insights.kind.no_change',
  mechanism: 'insights.kind.mechanism',
  test: 'insights.kind.test',
  missing_number: 'insights.kind.missing_number',
  answer_gap: 'insights.kind.answer_gap',
  answer_moved: 'insights.kind.answer_moved',
  described_wrong: 'insights.kind.described_wrong',
  source_lost: 'insights.kind.source_lost',
  engine_changed: 'insights.kind.engine_changed',
} as const;

export function kindWordKey(kind: string) {
  switch (kind) {
    case 'change':
      return kindWords.change;
    case 'no_change':
      return kindWords.no_change;
    case 'mechanism':
      return kindWords.mechanism;
    case 'test':
      return kindWords.test;
    case 'missing_number':
      return kindWords.missing_number;
    case 'answer_gap':
      return kindWords.answer_gap;
    case 'answer_moved':
      return kindWords.answer_moved;
    case 'described_wrong':
      return kindWords.described_wrong;
    case 'source_lost':
      return kindWords.source_lost;
    case 'engine_changed':
      return kindWords.engine_changed;
    default:
      return null;
  }
}

export const rungs = ['Counted', 'Direction', 'Holds'] as const;

/** The three-rung confidence ladder (18a §14 row 11). Facts sit off the ladder as mechanism checks. */
export function ConfidenceLadder({
  rung,
  confidence,
  anchor = 'confidence',
}: {
  rung: InsightRow['rung'];
  confidence: InsightConfidence;
  anchor?: string;
}) {
  const { t } = useWords();
  if (rung === null) {
    return (
      <Row wrap gap={8}>
        <Chip state="plain" anchor={anchor}>
          {t('insights.confidence.fact')}
        </Chip>
        <Text size="small" tone="dim">
          {t('insights.ladder.fact_note')}
        </Text>
      </Row>
    );
  }
  const activeIdx = rungs.indexOf(rung);
  return (
    <Way
      label={t('insights.ladder.label')}
      words={{
        done: t('insights.ladder.done'),
        now: t('insights.ladder.now'),
        ahead: t('insights.ladder.ahead'),
        failed: t('insights.ladder.failed'),
      }}
      steps={rungs.map((step, idx) => ({
        key: step,
        label: t(rungWords[step]),
        state: idx < activeIdx ? 'done' : idx === activeIdx ? 'now' : 'ahead',
        ...(idx === activeIdx ? { anchor } : {}),
        ...(idx === 0 && confidence === 'too_few_to_tell'
          ? { note: t('insights.ladder.too_few') }
          : idx === 0 && confidence === 'possible'
            ? { note: t('insights.ladder.one_source') }
            : {}),
      }))}
    />
  );
}

/** A short live-region note shown after an act succeeds. */
export function useTold(): readonly [ReactNode, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  return [
    <Announce key="told">
      {message === null ? null : <Note state="fair" icon="check" title={message} anchor="told" />}
    </Announce>,
    setMessage,
  ] as const;
}
