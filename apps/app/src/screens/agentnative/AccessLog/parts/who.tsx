/** Both identities of a row: the person, and what acted for them. */
import { roleWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { AgentBadge, Avatar, Col, Icon, Link, Row, Text } from '@superseo/ui';
import type { AuditRow } from './filter.ts';

const { useGo } = screenHooks('AccessLog');

type Caller = AuditRow['caller'];

/** A person by their letters, an agent of the platform by those of its type, and what else acts by a picture. */
function Face({ caller: { kind, name, agent_type: type } }: { caller: Caller }) {
  if (kind === 'person') return <Avatar name={name} beside />;
  if (kind === 'platform_agent') {
    const word = type ?? name;
    return <AgentBadge name={word} short={`${word.charAt(0).toUpperCase()}${word.charAt(1)}`} beside />;
  }
  return (
    <Icon
      name={kind === 'person_agent' ? 'terminal' : kind === 'job' ? 'clock' : 'eye'}
      size={24}
      tone={kind === 'person_agent' ? 'sea' : 'faint'}
    />
  );
}

/** What stands under the name, in words. */
export function useThrough(): (caller: Caller) => string | null {
  const { t, locale } = useWords();
  return ({ kind, client, product, job_kind, role }) => {
    if (kind === 'person') return role === null ? null : roleWord(locale, role);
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
      <Face caller={caller} />
      <Col grow gap={2}>
        <Text size="small" weight={600}>
          {caller.name}
        </Text>
        {through === null && caller.run_id === null ? null : (
          <Row wrap gap={6}>
            {through === null ? null : (
              <Text size="tiny" tone="dim">
                {through}
              </Text>
            )}
            {caller.run_id === null ? null : (
              <Link size="tiny" href={go.to('RunDetail', { run: caller.run_id })}>
                {t('accessLog.who.run')}
              </Link>
            )}
          </Row>
        )}
      </Col>
    </Row>
  );
}
