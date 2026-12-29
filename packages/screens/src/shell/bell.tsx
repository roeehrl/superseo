/** The notices of the person, from the bell. Chapter 18a section 3, chapter 28 section 8. */
import { Button, IconButton, Link, List, Popover, Row, Text, useTheme } from '@superseo/ui';
import { useRef, useState } from 'react';
import { type HostInstance, ScrollView, useWindowDimensions, View } from 'react-native';
import { ActAnswer } from '../answer/act.tsx';
import { Reading } from '../answer/read.tsx';
import { useActOperation } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import type { DataOf } from '../define/types.ts';
import { NoticeRow } from '../records/notice.tsx';
import { useMainRead } from './reads.ts';
import { useFrameWords } from './words.ts';

/** The last ones. The page of notifications has all of them. */
const shown = 12;

type Notices = DataOf<'main', 'notification.list'>;
type Look = 'none' | 'stop' | 'needs_you' | 'fyi';

/** A `stop` that is open wins, read or not. Then what asks for a yes and was not read. */
export function lookOfBell(notices: Pick<Notices, 'counts'> | null, hasNewAsk: boolean): Look {
  if (notices === null) return 'none';
  const { counts } = notices;
  if (counts.open.stop > 0) return 'stop';
  if (hasNewAsk) return 'needs_you';
  return counts.new > 0 ? 'fyi' : 'none';
}

const useNotices = (limit: number) =>
  useMainRead('notification.list', { limit }, { events: ['notice.*', 'approval.*'] });

function useLook(): Look {
  const read = useNotices(shown);
  // Asked apart, because a new one can stand behind a dozen others.
  const asks = useMainRead(
    'notification.list',
    { limit: 1, urgencies: ['needs_you'], is_new: true },
    { events: ['notice.*'] },
  );
  return lookOfBell(
    read.state === 'ready' ? read.data : null,
    asks.state === 'ready' && asks.data.items.length > 0,
  );
}

const bellLabels: Readonly<
  Record<Look, 'shell.bell.none' | 'shell.bell.stop' | 'shell.bell.needs_you' | 'shell.bell.fyi'>
> = {
  none: 'shell.bell.none',
  stop: 'shell.bell.stop',
  needs_you: 'shell.bell.needs_you',
  fyi: 'shell.bell.fyi',
};

/** On a phone the bell opens a page. Beside a menu it opens the last notices. */
export function Bell() {
  const { app, words, go } = useEngine();
  const { t } = useFrameWords();
  const { width } = useTheme();
  const window = useWindowDimensions();
  const [isOpen, setOpen] = useState(false);
  const button = useRef<HostInstance>(null);
  const look = useLook();
  if (app.server !== 'main') return null;
  const page = screenOf(app, 'PhoneNotifications');
  const isPhone = width === 'phone';
  return (
    <View>
      <View ref={button}>
        <IconButton
          icon="bell"
          label={t(bellLabels[look])}
          anchor="bell"
          onPress={() => {
            if (isPhone && page !== undefined) go(addressOf(page));
            else setOpen(true);
          }}
        />
        <Mark look={look} />
      </View>
      <Popover
        open={isOpen}
        onClose={() => setOpen(false)}
        beside={button}
        side="end"
        width={Math.min(420, Math.max(0, window.width - 16))}
        label={t('shell.bell.none')}
        anchor="notifications"
      >
        <Last onGone={() => setOpen(false)} closeLabel={words('answer.close')} />
      </Popover>
    </View>
  );
}

/** Filled while something has stopped, an outline while a yes is asked, and quiet for the rest. */
function Mark({ look }: { look: Look }) {
  const { colors } = useTheme();
  if (look === 'none') return null;
  return (
    <View
      aria-hidden
      pointerEvents="none"
      testID={`bell-${look}`}
      style={{
        position: 'absolute',
        top: 5,
        end: 5,
        width: 9,
        height: 9,
        borderRadius: 5,
        borderWidth: 1.5,
        borderColor: look === 'fyi' ? colors.ink3 : colors.magenta,
        backgroundColor: look === 'stop' ? colors.magenta : look === 'fyi' ? colors.ink3 : colors.chart,
      }}
    />
  );
}

function Last({ onGone, closeLabel }: { onGone: () => void; closeLabel: string }) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const read = useNotices(shown);
  const all = useActOperation('notification.read_mark', { refresh: ['notification.list'] });
  const allPage = screenOf(app, 'PhoneNotifications');
  const settingsPage = screenOf(app, 'Notifications');
  return (
    <View style={{ padding: 12, gap: 8 }}>
      <ScrollView style={{ maxHeight: 460 }}>
        <Reading read={read}>
          {({ items }) =>
            items.length === 0 ? (
              <Text tone="faint">{t('shell.bell.empty')}</Text>
            ) : (
              <List label={t('shell.bell.none')}>
                {items.map((notice, place) => (
                  <NoticeRow
                    key={notice.id}
                    notice={notice}
                    onOpen={onGone}
                    last={place === items.length - 1}
                  />
                ))}
              </List>
            )
          }
        </Reading>
      </ScrollView>
      <Row wrap gap={12}>
        <Button
          label={t('shell.bell.mark_all')}
          size="small"
          busy={all.isBusy}
          disabled={all.whyNot !== null || read.state !== 'ready' || read.data.counts.new === 0}
          reason={all.whyNot ?? undefined}
          call={{ operation: 'notification.read_mark', input: { all: true } }}
          onPress={() => void all.act({ all: true })}
        />
        {allPage === undefined ? null : (
          <Link href={addressOf(allPage)} onPress={onGone}>
            {t('shell.bell.all')}
          </Link>
        )}
        {settingsPage === undefined ? null : (
          <Link href={addressOf(settingsPage)} onPress={onGone}>
            {t('shell.bell.settings')}
          </Link>
        )}
        <Button label={closeLabel} size="small" kind="ghost" onPress={onGone} />
      </Row>
      <ActAnswer act={all} label={t('shell.bell.mark_all')} />
    </View>
  );
}
