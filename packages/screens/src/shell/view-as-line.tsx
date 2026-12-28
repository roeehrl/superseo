/** Active "View as" support session banner, non-dismissible on every admin screen. Chapter 05 section 3. */
import { Link, Text, useTheme } from '@superseo/ui';
import { View } from 'react-native';
import { roleReaches } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { useStore } from '../define/store.ts';
import { useAdminRead } from './reads.ts';
import { useFrameWords } from './words.ts';

const noEvents = { events: [] } as const;

const roleWordKeys = {
  owner: 'role.owner',
  admin: 'role.admin',
  member: 'role.member',
  viewer: 'role.viewer',
} as const;

export function ViewAsLine() {
  const { app, clock, session, words } = useEngine();
  const { colors } = useTheme();
  const { t } = useFrameWords();
  const now = useStore(session);
  const isAdmin =
    app.server === 'admin' && now.state === 'signed_in' && roleReaches('admin', now.person.role, 'admin');
  const sessions = useAdminRead('support.view_as_list', isAdmin ? { limit: 1 } : null, noEvents);
  if (!isAdmin || sessions.state !== 'ready') return null;
  const currentMs = clock.now().getTime();
  const active = sessions.data.open.filter(
    (entry) => entry.is_open && new Date(entry.ends_at).getTime() > currentMs,
  );
  if (active.length === 0) return null;
  const support = screenOf(app, 'AdminSupport');
  const hasWrites = active.some((entry) => entry.writing !== null);
  return (
    <View
      role="status"
      testID="view-as-banner"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: hasWrites ? colors.watchWash : colors.magentaWash,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
    >
      <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
        {active.map((entry) => {
          const roleLabel = t(roleWordKeys[entry.reads_as.role]);
          const key = entry.writing === null ? 'shell.view_as.read_only' : 'shell.view_as.writes';
          return (
            <Text key={entry.id} size="small">
              {t(key, {
                org: entry.organization.name,
                role: roleLabel,
                at: words.format.time(entry.ends_at),
              })}
            </Text>
          );
        })}
      </View>
      {support === undefined ? null : (
        <Link href={addressOf(support, { session: active[0]?.id })} anchor="view-as-support">
          {t('shell.view_as.open')}
        </Link>
      )}
    </View>
  );
}
