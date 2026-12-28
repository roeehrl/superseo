/** What the product is, and what holds for a sign-in. Fixed text, but for the time of the check. */
import {
  Card,
  Col,
  Cols,
  Dot,
  Eyebrow,
  Heading,
  Link,
  Row,
  Stack,
  Text,
  useTheme,
  Way,
  type WayStep,
} from '@superseo/ui';
import { useEngine } from '../../define/engine.ts';
import type { Server } from '../../define/types.ts';
import { useWords } from '../../define/use-words.ts';
import { useFrameWords } from '../../shell/words.ts';
import { useHost } from './halves.tsx';
import type { Health } from './health.ts';
import { useHealth } from './use-health.ts';

const day = 86_400_000;
/** Chapter 24 section 4: how long a session lasts, and how long unused. */
const lasts = {
  main: { whole: 30 * day, unused: 14 * day },
  admin: { whole: day / 2, unused: day / 24 },
} as const satisfies Record<Server, { whole: number; unused: number }>;

/** The title of the page. On a phone the form stands right under it. */
export function Title() {
  const { t } = useWords();
  const isAdmin = useEngine().app.server === 'admin';
  return (
    <Col gap={12}>
      <Eyebrow>{t('signIn.about.eyebrow')}</Eyebrow>
      <Heading level={1}>{t(isAdmin ? 'signIn.about.admin_title' : 'signIn.about.title')}</Heading>
    </Col>
  );
}

const loop = [
  { key: 'learn', label: 'signIn.loop.learn', note: 'signIn.loop.learn_about', state: 'done' },
  { key: 'plan', label: 'signIn.loop.plan', note: 'signIn.loop.plan_about', state: 'done' },
  { key: 'draft', label: 'signIn.loop.draft', note: 'signIn.loop.draft_about', state: 'done' },
  { key: 'approve', label: 'signIn.loop.approve', note: 'signIn.loop.approve_about', state: 'now' },
  { key: 'out', label: 'signIn.loop.out', note: 'signIn.loop.out_about', state: 'ahead' },
  { key: 'measure', label: 'signIn.loop.measure', note: 'signIn.loop.measure_about', state: 'ahead' },
] as const satisfies readonly { key: string; label: string; note: string; state: WayStep['state'] }[];

/** The words and the six steps. In two halves the title stands over them. */
export function About({ withTitle = false }: { withTitle?: boolean }) {
  const { t } = useWords();
  const isAdmin = useEngine().app.server === 'admin';
  return (
    <Stack gap={32}>
      {withTitle ? <Title /> : null}
      <Text size="large" tone="dim">
        {t(isAdmin ? 'signIn.about.admin_text' : 'signIn.about.text')}
      </Text>
      {isAdmin ? null : (
        <Way
          label={t('signIn.loop.label')}
          words={{
            done: t('signIn.loop.state.done'),
            now: t('signIn.loop.state.now'),
            ahead: t('signIn.loop.state.ahead'),
            failed: t('signIn.loop.state.failed'),
          }}
          steps={loop.map(({ key, label, note, state }) => ({
            key,
            label: t(label),
            note: t(note),
            state,
          }))}
        />
      )}
    </Stack>
  );
}

/** What holds for every sign-in here, in one box. */
export function WhatHolds() {
  const { t, format } = useWords();
  const { t: frame } = useFrameWords();
  const { app, config } = useEngine();
  const { server } = app;
  const host = useHost();
  const { whole, unused } = lasts[server];
  const isWide = useTheme().width === 'wide';
  const cancelUrl = server === 'main' ? config.cancelUrl : null;
  const told = (
    <>
      <Told
        title={t('signIn.where.title')}
        text={
          server === 'admin' ? frame('shell.sign_in.where_admin', { host }) : t('signIn.where.text', { host })
        }
      />
      <Told
        title={t('signIn.sessions.title')}
        text={t('signIn.sessions.text', { whole: format.duration(whole), unused: format.duration(unused) })}
      />
      <Told
        title={t('signIn.record.title')}
        text={t(server === 'admin' ? 'signIn.record.admin' : 'signIn.record.text')}
      />
      <Status health={useHealth()} />
    </>
  );
  return (
    <Stack gap={12}>
      <Card body="tight" label={t('signIn.where.title')}>
        {/* All four in one line on their half, and as many as fit elsewhere. */}
        {isWide ? (
          <Row align="start" gap={16}>
            {told}
          </Row>
        ) : (
          <Cols min={160}>{told}</Cols>
        )}
      </Card>
      {cancelUrl === null ? null : (
        <Row wrap gap={8} align="center" anchor="cancel-purchase">
          <Link href={cancelUrl} size="small" lang="he" anchor="cancel-purchase-link">
            {t('signIn.cancel.he')}
          </Link>
          <Text size="small" tone="dim">
            {t('signIn.cancel.en')}
          </Text>
        </Row>
      )}
    </Stack>
  );
}

function Told({ title, text }: { title: string; text: string }) {
  return (
    <Col grow gap={4}>
      <Eyebrow>{title}</Eyebrow>
      <Text size="small">{text}</Text>
    </Col>
  );
}

const statuses = {
  normal: { words: 'signIn.status.normal', dot: 'fair' },
  down: { words: 'signIn.status.down', dot: 'foul' },
  away: { words: 'signIn.status.away', dot: 'foul' },
} as const satisfies Record<Health['state'], { words: string; dot: string }>;

function Status({ health }: { health: Health | null }) {
  const { t, format } = useWords();
  return (
    <Col grow gap={4} anchor="status" label={t('signIn.status.title')}>
      <Eyebrow>{t('signIn.status.title')}</Eyebrow>
      {health === null ? (
        <Text size="small" tone="faint">
          {t('signIn.status.asking')}
        </Text>
      ) : (
        <>
          <Row gap={6}>
            <Dot state={statuses[health.state].dot} />
            <Text size="small" grow>
              {t(statuses[health.state].words)}
            </Text>
          </Row>
          <Text size="tiny" face="mono" tone="faint">
            {t('signIn.status.checked', { time: format.time(health.checked_at) })}
          </Text>
        </>
      )}
    </Col>
  );
}
