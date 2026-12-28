/** The state of the platform in one line: what is stopped, how busy the workers are, and what is tried again. */
import { useWords } from '@superseo/screens/define';
import { Chip, Panel, Row, Text } from '@superseo/ui';
import type { Stats, SwitchState, Workers } from './operations.ts';

export function Board({
  stats,
  switches,
  workers,
}: {
  stats: Stats;
  switches: readonly SwitchState[];
  workers: readonly Workers['workers'][number][];
}) {
  const { t, format } = useWords();
  const stops = (key: SwitchState['key']) =>
    switches.some((one) => one.key === key && (one.is_on || one.hard_off));
  const agents = switches.filter(({ key, is_on }) => key === 'kill.org_agents' && is_on).length;
  const running = workers.filter(({ health }) => health !== 'silent');
  const busy = running.reduce((sum, worker) => sum + worker.running.length, 0);
  const slots = running.reduce((sum, { concurrency }) => sum + concurrency, 0);
  const retrying = stats.queues.reduce((sum, queue) => sum + queue.retrying, 0);
  const [newest] = running;
  const outbound = stops('kill.outbound');
  const browser = stops('kill.browser');
  return (
    <Panel anchor="board" label={t('adminOperations.board.title')}>
      <Row wrap gap={8} justify="spread">
        <Row wrap gap={8}>
          <Chip state={outbound ? 'foul' : 'fair'}>
            {t(outbound ? 'adminOperations.board.outbound_off' : 'adminOperations.board.outbound_on')}
          </Chip>
          <Chip state={browser ? 'foul' : 'fair'}>
            {t(browser ? 'adminOperations.board.browser_off' : 'adminOperations.board.browser_on')}
          </Chip>
          <Chip state={agents === 0 ? 'fair' : 'foul'}>
            {agents === 0
              ? t('adminOperations.board.agents_on')
              : t('adminOperations.board.agents_off', { count: agents })}
          </Chip>
          <Chip state={running.length === 0 ? 'foul' : 'fair'}>
            {running.length === 0
              ? t('adminOperations.board.no_worker')
              : t('adminOperations.board.worker', { count: slots, busy: format.number(busy) })}
          </Chip>
          {retrying === 0 ? null : (
            <Chip state="watch">{t('adminOperations.board.retrying', { count: retrying })}</Chip>
          )}
        </Row>
        {newest === undefined ? null : (
          <Text size="small" tone="faint" face="mono">
            {t('adminOperations.board.release', {
              release: newest.release,
              at: format.dateTime(newest.started_at),
            })}
          </Text>
        )}
      </Row>
    </Panel>
  );
}
