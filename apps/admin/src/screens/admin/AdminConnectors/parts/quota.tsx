/** How much of a quota is used, and who uses it while it is near its end. */
import { useWords } from '@superseo/screens/define';
import { Chip, Col, Progress, Row, Text } from '@superseo/ui';
import type { Connector, Quota } from './connector.ts';

export function QuotaUse({ quota, whole = false }: { quota: Quota; whole?: boolean }) {
  const { t, format } = useWords();
  const { name, used, limit, unit, used_percent, is_near_end, most_used_by, resets_at } = quota;
  const said =
    limit === null
      ? t('adminConnectors.quota.count', { used: format.number(used), unit })
      : t('adminConnectors.quota.of', { used: format.number(used), limit: format.number(limit), unit });
  return (
    <Col gap={4}>
      {used_percent === null ? null : (
        <Progress
          label={name}
          share={used_percent / 100}
          value={said}
          state={is_near_end ? 'watch' : 'plain'}
        />
      )}
      <Row wrap gap={8}>
        <Text size="small">{`${name}: ${said}`}</Text>
        {is_near_end ? <Chip state="watch">{t('adminConnectors.quota.near')}</Chip> : null}
      </Row>
      {most_used_by.length === 0 ? null : (
        <Text size="small" tone="dim">
          {t('adminConnectors.quota.most', {
            names: format.list(most_used_by.map((one) => `${one.org_name} (${format.number(one.used)})`)),
          })}
        </Text>
      )}
      {whole && resets_at !== null ? (
        <Text size="small" tone="faint">
          {t('adminConnectors.quota.resets', { at: format.dateTime(resets_at) })}
        </Text>
      ) : null}
    </Col>
  );
}

/** The one that ends first. The drawer has them all. */
export function FirstQuota({ connector }: { connector: Connector }) {
  const { t } = useWords();
  const [first] = [...connector.quotas].sort(
    (one, other) => (other.used_percent ?? -1) - (one.used_percent ?? -1),
  );
  return first === undefined ? (
    <Text size="small" tone="faint">
      {t('adminConnectors.quota.none')}
    </Text>
  ) : (
    <QuotaUse quota={first} />
  );
}
