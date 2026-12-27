/** Both identities of a row: the person, and what acted for them. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Col, Icon, type IconName, Link, Row, Text } from '@superseo/ui';
import type { AuditRow, CallerKind } from './filter.ts';

const { useGo } = screenHooks('AccessLog');

type Caller = AuditRow['caller'];

const icons = {
  person: 'user',
  person_agent: 'terminal',
  platform_agent: 'bot',
  job: 'clock',
  support: 'eye',
} as const satisfies Record<CallerKind, IconName>;

/** What stands under the name, in words. */
export function useThrough(): (caller: Caller) => string | null {
  const { t } = useWords();
  return ({ kind, client, product, job_kind }) => {
    if (kind === 'person_agent') return client === null ? null : t('accessLog.who.via', { client });
    if (kind === 'platform_agent')
      return product === null ? null : t('accessLog.who.for_product', { product: product.name });
    if (kind === 'job') return job_kind === null ? null : t('accessLog.who.job', { job: job_kind });
    return kind === 'support' ? t('accessLog.actor.support') : null;
  };
}

export function Who({ caller }: { caller: Caller }) {
  const { t } = useWords();
  const go = useGo();
  const through = useThrough()(caller);
  return (
    <Row gap={8} align="start">
      <Icon name={icons[caller.kind]} size={14} tone="faint" />
      <Col grow gap={2}>
        <Text size="small" weight={600}>
          {caller.name}
        </Text>
        {through === null ? null : (
          <Text size="tiny" tone="dim">
            {through}
          </Text>
        )}
        {caller.run_id === null ? null : (
          <Link href={go.to('RunDetail', { run: caller.run_id })}>{t('accessLog.who.run')}</Link>
        )}
      </Col>
    </Row>
  );
}
