/** The person's own menu: who they are, how they see the app, where they are signed in. Chapter 18a section 3. */
import { ApiFault } from '@superseo/api-client';
import type { Refusal } from '@superseo/api-contract/primitives';
import { type Locale, showingWord, themeWord } from '@superseo/i18n';
import {
  Field,
  IconButton,
  Input,
  Menu,
  type MenuItem,
  Modal,
  Note,
  Row,
  SectionHead,
  Segments,
  Select,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { useRef, useState } from 'react';
import { type HostInstance, View } from 'react-native';
import { showingLevels } from '../agent/bar.tsx';
import { ActAnswer, ActButton } from '../answer/act.tsx';
import { Reading } from '../answer/read.tsx';
import { FaultNote, RefusalNote } from '../answer/refusal.tsx';
import { useActOperation } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { setsPreference, usePreferences, useSession, useSignOut } from '../session/use-session.ts';
import { useMainRead } from './reads.ts';
import { useFrameWords } from './words.ts';

export function PersonMenu() {
  const engine = useEngine();
  const { app, words } = engine;
  const { t, locale } = useFrameWords();
  const session = useSession();
  const signOut = useSignOut();
  const isPhone = useTheme().width === 'phone';
  const [open, setOpen] = useState<'menu' | 'you' | null>(null);
  const button = useRef<HostInstance>(null);
  const [wrong, setWrong] = useState<Refusal | ApiFault | null>(null);
  async function leave(): Promise<void> {
    setWrong(null);
    try {
      const answer = await signOut();
      if (answer?.status === 'refused') setWrong(answer.refusal);
    } catch (error) {
      if (!(error instanceof ApiFault)) throw error;
      setWrong(error);
    }
  }
  if (session.state !== 'signed_in') return null;
  const { person, role } = session.person;
  // No agent takes part on a phone, so neither its logins nor how much it shows are there (18b section 6.0).
  const logins = isPhone ? undefined : screenOf(app, 'AgentLogins');
  const close = () => setOpen(null);
  const items: readonly MenuItem[] = [
    {
      key: 'you',
      label: t('shell.person.you'),
      icon: 'user',
      detail: t(app.server === 'main' ? 'shell.person.you_detail' : 'shell.person.you_detail_admin'),
      onPress: () => setOpen('you'),
    },
    ...(logins === undefined
      ? []
      : [
          {
            key: 'logins',
            label: t('screen.AgentLogins'),
            icon: 'key' as const,
            href: addressOf(logins),
            onPress: close,
          },
        ]),
    {
      key: 'out',
      label: t('shell.person.sign_out'),
      icon: 'right',
      divided: true,
      onPress: () => {
        close();
        void leave();
      },
    },
  ];
  const roleName =
    role === null
      ? ''
      : app.server === 'admin'
        ? t(`staff_role.${role}` as 'staff_role.owner')
        : words.role(role);
  return (
    <View>
      <View ref={button}>
        <IconButton
          icon="user"
          label={`${t('shell.person.menu')}: ${person.name}${roleName === '' ? '' : `, ${roleName}`}`}
          anchor="person-menu"
          expanded={open === 'menu'}
          onPress={() => setOpen('menu')}
        />
      </View>
      <Menu
        open={open === 'menu'}
        onClose={close}
        beside={button}
        label={`${person.name}${roleName === '' ? '' : ` · ${roleName}`}`}
        closeLabel={words('answer.close')}
        items={items}
      />
      {wrong === null ? null : wrong instanceof ApiFault ? (
        <FaultNote fault={wrong} about={t('shell.person.still_in')} onRetry={() => void leave()} />
      ) : (
        <RefusalNote refusal={wrong} />
      )}
      <Modal
        open={open === 'you'}
        onClose={close}
        title={t('shell.person.you')}
        closeLabel={words('answer.close')}
        anchor="person"
      >
        {open === 'you' ? (
          <Stack>
            <Text tone="dim">{roleName}</Text>
            {app.server === 'main' ? <Profile name={person.name} /> : null}
            <Preferences locale={locale} />
            {app.server === 'main' ? <Sessions /> : null}
          </Stack>
        ) : null}
      </Modal>
    </View>
  );
}

/** Hermes on a phone has neither list. The person then picks their device's zone, and a language by its code. */
function zonesOf(): readonly string[] {
  return 'supportedValuesOf' in Intl ? Intl.supportedValuesOf('timeZone') : [];
}
function namesOfLanguages(tag: string): (language: string) => string {
  if (!('DisplayNames' in Intl)) return (language) => language;
  const names = new Intl.DisplayNames([tag], { type: 'language' });
  return (language) => names.of(language) ?? language;
}

/** Only what the person changed is sent, so a field that they left alone keeps what it has. */
function Profile({ name }: { name: string }) {
  const { platform, locale: own, app } = useEngine();
  const { t } = useFrameWords();
  const act = useActOperation('member.profile_update', { refresh: ['member.list'] });
  const [change, setChange] = useState<{ name?: string; locale?: string; time_zone?: string }>({});
  const zones = useState(zonesOf)[0];
  const languages = useMainRead('org.get', {}, { events: [] });
  const nameOf = namesOfLanguages(own.tag);
  const known =
    languages.state === 'ready'
      ? [languages.data.default_language, ...languages.data.other_languages]
      : [own.tag];
  if (app.operations['member.profile_update'] === undefined) return null;
  return (
    <Stack>
      <SectionHead title={t('shell.person.profile')} level={3} />
      <Field label={t('shell.person.name')}>
        <Input value={change.name ?? name} onChange={(next) => setChange({ ...change, name: next })} />
      </Field>
      <Row wrap gap={12} align="start">
        <View style={{ flex: 1, minWidth: 180 }}>
          <Field label={t('shell.person.language')}>
            <Select
              value={change.locale ?? null}
              empty={t('shell.person.as_is')}
              closeLabel={t('answer.close')}
              options={[...new Set(['en', ...known])].map((value) => ({
                value,
                label: nameOf(value),
              }))}
              onChange={(locale) => setChange({ ...change, locale })}
            />
          </Field>
        </View>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Field label={t('shell.person.time_zone')}>
            <Select
              value={change.time_zone ?? null}
              empty={t('shell.person.as_is')}
              closeLabel={t('answer.close')}
              options={[...new Set([platform.device.timeZone, ...zones])].map((value) => ({
                value,
                label: value,
              }))}
              onChange={(time_zone) => setChange({ ...change, time_zone })}
            />
          </Field>
        </View>
      </Row>
      <Row>
        <ActButton act={act} input={change} label={t('shell.person.save')} />
      </Row>
      {act.now.state === 'ok' ? <Note state="fair" title={t('shell.person.saved')} told /> : null}
    </Stack>
  );
}

function Preferences({ locale }: { locale: Locale }) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const prefs = usePreferences();
  const level = useTheme().width === 'phone' ? null : prefs.showing_level;
  return (
    <Stack>
      {/* The admin app is always on the night chart (17 section 3). */}
      {app.server === 'admin' || (prefs.scheme === 'system' && prefs.showing_level === null) ? null : (
        <Field label={t('shell.person.theme')}>
          <Segments
            options={(['day', 'night'] as const).map((value) => ({
              value,
              label: themeWord(locale, value),
              call: setsPreference({ theme: value }),
            }))}
            value={prefs.scheme === 'night' ? 'night' : 'day'}
            onChange={(theme) => prefs.set({ theme })}
          />
        </Field>
      )}
      {level === null ? null : (
        <Field label={t('shell.person.showing')} hint={t(`shell.showing.${level}`)}>
          <Segments
            options={showingLevels.map((value) => ({
              value,
              label: showingWord(locale, value),
              call: setsPreference({ showing_level: value }),
            }))}
            value={level}
            onChange={(showing_level) => prefs.set({ showing_level })}
          />
        </Field>
      )}
      <ActAnswer act={prefs.act} label={t('shell.person.theme')} />
    </Stack>
  );
}

function Sessions() {
  const { words, session } = useEngine();
  const { t } = useFrameWords();
  const now = useSession();
  const read = useMainRead('member.session_list', {}, { events: [] });
  const end = useActOperation('member.session_end', { refresh: ['member.session_list'] });
  const here = now.state === 'signed_in' ? now.person.session_id : null;
  if (session.get().state !== 'signed_in') return null;
  return (
    <Stack>
      <SectionHead title={t('shell.person.sessions')} level={3} />
      <Reading read={read}>
        {(data) => (
          <Stack gap={8}>
            {data.sessions.map((row) => (
              <Row key={row.id} wrap gap={8}>
                <Text>{row.device_name}</Text>
                <Text size="small" tone="faint">
                  {row.id === here ? t('shell.person.session_here') : words.format.dateTime(row.last_used_at)}
                </Text>
                {row.id === here ? null : (
                  <ActButton
                    act={end}
                    input={{ session_id: row.id }}
                    label={t('shell.person.session_end')}
                    size="small"
                  />
                )}
              </Row>
            ))}
          </Stack>
        )}
      </Reading>
    </Stack>
  );
}
