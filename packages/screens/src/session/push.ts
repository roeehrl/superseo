/** Notices on this device (chapter 05 section 6): the person turns them on, and signing out takes the device away. */
import { useCallback, useEffect, useState } from 'react';
import { type Act, useActOperation } from '../data/use-act.ts';
import { type Engine, useEngine } from '../define/engine.ts';
import type { PushPermission } from '../platform/types.ts';
import { useSession } from './use-session.ts';

const idName = 'push_device';
const lists = ['notification.device_list', 'notification.pref_get'];
/** The names of the two channels, as the settings of a phone show them. */
const wordsOf = (words: Engine['words']) => ({
  stop: words('phone.channel_stop'),
  needs_you: words('phone.channel_needs_you'),
});

/** Tells the server this device's address, or that it takes no push any more. */
async function register(engine: Engine): Promise<PushPermission> {
  const { platform, cache, config, words } = engine;
  const found = await platform.push.register(config, wordsOf(words));
  if (found === null) return platform.push.permission(config);
  const answer = await cache.call('notification.device_register', found, { idempotencyKey: cache.newKey() });
  if (answer.status !== 'ok') return 'not_asked';
  platform.tab.set(idName, (answer.data as { id: string }).id);
  cache.refresh(lists);
  return 'yes';
}

export interface PushHere {
  /** Null until the device has said. */
  readonly permission: PushPermission | null;
  /** Asks the person, on a press of theirs. */
  readonly turnOn: () => Promise<void>;
  /** While the person, the push service and the server are asked. */
  readonly isBusy: boolean;
  /** The push service gave no address: the person may try again. */
  readonly hasFailed: boolean;
  /** What the server said to the address of this device, for `ActAnswer`. */
  readonly act: Act<unknown, object>;
}

/** For the settings of notices, and for the frame, which keeps the address of a device that said yes current. */
export function usePush(): PushHere {
  const engine = useEngine();
  const { platform, config, words } = engine;
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const act = useActOperation('notification.device_register', {
    // The address of a device is a secret of it.
    forgets: true,
    refresh: lists,
    onDone: (data) => platform.tab.set(idName, (data as { id: string }).id),
  });
  useEffect(() => {
    let isHere = true;
    void platform.push.permission(config).then((now) => isHere && setPermission(now));
    return () => {
      isHere = false;
    };
  }, [platform, config]);
  const send = act.act;
  const turnOn = useCallback(async () => {
    setIsAsking(true);
    setHasFailed(false);
    try {
      const found = await platform.push.register(config, wordsOf(words));
      if (found !== null) await send(found);
    } catch {
      setHasFailed(true);
    }
    setPermission(await platform.push.permission(config));
    setIsAsking(false);
  }, [platform, config, words, send]);
  return { permission, turnOn, act, isBusy: isAsking || act.isBusy, hasFailed };
}

/** Once for the app: opens what a pressed notice names, and keeps the address of this device true. */
export function useNotices(): void {
  const engine = useEngine();
  const session = useSession();
  const { platform } = engine;
  const isMain = engine.app.server === 'main';
  const sessionId = session.state === 'signed_in' && !session.is_kept ? session.person.session_id : null;

  useEffect(() => {
    if (!isMain) return;
    return platform.push.onOpened((link) => {
      const address = engine.inside(link);
      if (address !== null) engine.go(address);
    });
  }, [engine, platform, isMain]);

  // An address of a push service changes, and only the device knows. One that was allowed says it at each opening.
  useEffect(() => {
    if (!isMain || sessionId === null) return;
    void platform.push
      .permission(engine.config)
      .then((now) => (now === 'yes' ? register(engine) : null))
      .catch(() => {});
    // The server takes the device of a session off its list when the session ends.
    return engine.session.onSignedOut(async () => {
      platform.tab.remove(idName);
      await platform.push.forget();
    });
  }, [engine, platform, isMain, sessionId]);
}
