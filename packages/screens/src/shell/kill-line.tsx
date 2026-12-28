/** Active stop switches, said on every admin screen under the top bar. Chapter 18b section 5.1. */
import { Link, Text, useTheme } from '@superseo/ui';
import { View } from 'react-native';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { useAdminRead } from './reads.ts';
import { useFrameWords } from './words.ts';

const pauses = { events: ['pause.*'] } as const;

export function KillLine() {
  const { app, words } = useEngine();
  const { colors } = useTheme();
  const { t } = useFrameWords();
  const kills = useAdminRead('kill.list', {}, pauses);
  if (kills.state !== 'ready') return null;
  const active = kills.data.switches.filter(({ is_on, hard_off }) => is_on || hard_off);
  if (active.length === 0) return null;
  const operations = screenOf(app, 'AdminOperations');
  return (
    <View
      role="status"
      testID="kill-banner"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: colors.foulWash,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
    >
      <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
        {active.map(({ key, name, org_id, org_name, is_on, hard_off, set_by, set_at, reason }) => {
          const who = set_by ?? t('records.somebody');
          const when = set_at === null ? '' : words.format.dateTime(set_at);
          const text =
            hard_off && !is_on
              ? t('shell.kill.hard', { name })
              : org_id !== null
                ? t(set_at === null ? 'shell.kill.org_plain' : 'shell.kill.org', {
                    name,
                    org: org_name ?? org_id,
                    who,
                    when,
                  })
                : t(set_at === null ? 'shell.kill.active_plain' : 'shell.kill.active', {
                    name,
                    who,
                    when,
                  });
          return (
            <Text key={`${key}-${org_id ?? 'all'}`} size="small">
              {reason === '' ? text : `${text} ${reason}`}
            </Text>
          );
        })}
      </View>
      {operations === undefined ? null : (
        <Link href={addressOf(operations)} anchor="kill-operations">
          {t('shell.kill.open')}
        </Link>
      )}
    </View>
  );
}
