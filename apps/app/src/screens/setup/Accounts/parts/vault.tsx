/** Vault entries list, client-sealed secret modal (with 2-step username & TOTP/QR/migration), remove entry, and platform sign-in switch. */
import { ActAnswer, ActButton, ListReading, RefusalNote } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { usePerson } from '@superseo/screens/session';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Modal,
  Note,
  Row,
  Select,
  Text,
} from '@superseo/ui';
import { useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { canDecodeQrImage, readQrFromFile } from './qr.ts';
import { packSignIn, parseAuthenticatorInput, sealVaultValue } from './seal.ts';
import {
  type Account,
  accountRefresh,
  defaultOriginForNetwork,
  placeLabel,
  type RunnerRow,
  vaultKindOptions,
  vaultKindWords,
} from './shared.ts';

const { useRead, useAct } = screenHooks('Accounts');

/** Returns true only for a pure http/https origin (scheme + host + optional port, no path/query/hash/userinfo). */
function isPureOrigin(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.origin === trimmed &&
      parsed.username === '' &&
      parsed.password === ''
    );
  } catch {
    return false;
  }
}

function QrFileButton({
  label,
  anchor,
  onRead,
  onError,
}: {
  label: string;
  anchor: string;
  onRead: (text: string) => void;
  onError: (message: string) => void;
}) {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || !canDecodeQrImage()) return null;
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file === undefined) return;
      void readQrFromFile(file).then(onRead, (error: unknown) => {
        onError(error instanceof Error ? error.message : 'Could not read QR image.');
      });
    };
    input.click();
  };
  return <Button label={label} size="small" kind="ghost" icon="upload" anchor={anchor} onPress={pick} />;
}

export function VaultModal({
  accounts,
  runners,
  initialAccountId,
  initialKind,
  onClose,
}: {
  accounts: readonly Account[];
  runners: readonly RunnerRow[];
  initialAccountId?: string;
  initialKind?: 'password' | 'totp_seed';
  onClose: () => void;
}) {
  const { t } = useWords();
  const engine = useEngine();
  const { words } = engine;
  const person = usePerson();
  useHold('dialog', true);

  const startingAccount =
    (initialAccountId === undefined
      ? undefined
      : accounts.find((account) => account.id === initialAccountId)) ?? accounts[0];

  const activeRunners = runners.filter(({ health }) => health === 'online' || health === 'off');
  const firstOnlineRunner = activeRunners.find(({ health }) => health === 'online');
  const defaultPlaceFor = (account: Account | undefined) =>
    account?.runs_on === 'runner_only' ? (firstOnlineRunner?.id ?? '') : 'cloud';

  const [accountId, setAccountId] = useState(startingAccount?.id ?? '');
  const [kind, setKind] = useState<'password' | 'totp_seed'>(initialKind ?? 'password');
  const [label, setLabel] = useState('');
  const [origin, setOrigin] = useState(() =>
    initialAccountId !== undefined && startingAccount !== undefined
      ? defaultOriginForNetwork(startingAccount.place.network)
      : '',
  );
  const [originTouched, setOriginTouched] = useState(false);
  const [username, setUsername] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [migrationIndex, setMigrationIndex] = useState('0');
  const [placeKey, setPlaceKey] = useState(() => defaultPlaceFor(startingAccount));
  const [sealError, setSealError] = useState<string | null>(null);

  const isDirty = label.trim() !== '' || origin.trim() !== '' || username.trim() !== '' || secretValue !== '';
  useHold('dirty', isDirty);

  const selectedAccount = accounts.find((account) => account.id === accountId);
  const isRunnerOnly = selectedAccount?.runs_on === 'runner_only';
  const selectedRunner = placeKey === 'cloud' ? undefined : activeRunners.find((r) => r.id === placeKey);
  const placeInvalid =
    placeKey === '' ||
    (placeKey === 'cloud' && isRunnerOnly) ||
    (placeKey !== 'cloud' && selectedRunner?.health !== 'online');

  const sealFor =
    placeKey === '' || placeKey === 'cloud'
      ? { place: 'cloud' as const }
      : { place: 'runner' as const, runner_id: placeKey };

  const keyRead = useRead('browser.vault_list', placeInvalid ? null : { limit: 1, seal_for: sealFor }, {
    events: [],
  });
  const sealTo = keyRead.state === 'ready' ? keyRead.data.seal_to : null;

  const parsedTotp = useMemo(
    () => (kind === 'totp_seed' && secretValue.trim() !== '' ? parseAuthenticatorInput(secretValue) : null),
    [kind, secretValue],
  );
  const selectedTotpEntry = parsedTotp?.ok
    ? (parsedTotp.entries[Number(migrationIndex)] ?? parsedTotp.entries[0] ?? null)
    : null;

  const clearSecrets = () => {
    setUsername('');
    setSecretValue('');
    setMigrationIndex('0');
  };

  const setAct = useAct('browser.vault_set', {
    refresh: ['browser.vault_list', ...accountRefresh],
    forgets: true,
    onDone: () => {
      clearSecrets();
      onClose();
    },
  });

  const placeOptions = [
    { value: 'cloud', label: t('accounts.place.cloud'), disabled: isRunnerOnly },
    ...activeRunners.map((runner) => ({
      value: runner.id,
      label:
        runner.health === 'off'
          ? t('accounts.vault.place_runner_off_label', { name: runner.label })
          : runner.label,
      disabled: runner.health === 'off',
    })),
  ];

  const originTrimmed = origin.trim();
  const originInvalid = originTrimmed !== '' && !isPureOrigin(originTrimmed);
  const totpInvalid = kind === 'totp_seed' && secretValue.trim() !== '' && parsedTotp?.ok === false;
  const orgMissing = person.org_id === null;
  const incomplete =
    accountId === '' ||
    label.trim() === '' ||
    originTrimmed === '' ||
    originInvalid ||
    secretValue.trim() === '' ||
    totpInvalid ||
    (kind === 'totp_seed' && selectedTotpEntry === null) ||
    placeInvalid ||
    orgMissing ||
    sealTo === null;

  const onAccountChange = (nextId: string) => {
    setAccountId(nextId);
    const nextAccount = accounts.find((account) => account.id === nextId);
    if (nextAccount?.runs_on === 'runner_only' && placeKey === 'cloud') {
      setPlaceKey(firstOnlineRunner?.id ?? '');
    }
    if (initialAccountId !== undefined && !originTouched && nextAccount !== undefined) {
      setOrigin(defaultOriginForNetwork(nextAccount.place.network));
    }
  };

  const onKindChange = (nextKind: 'password' | 'totp_seed') => {
    setKind(nextKind);
    setSealError(null);
    setSecretValue('');
    setMigrationIndex('0');
  };

  const submit = async () => {
    setSealError(null);
    if (person.org_id === null) {
      setSealError(t('accounts.vault.no_org'));
      return;
    }
    if (originInvalid) {
      setSealError(t('accounts.vault.origin_invalid'));
      return;
    }
    if (kind === 'totp_seed' && (parsedTotp === null || !parsedTotp.ok || selectedTotpEntry === null)) {
      setSealError(parsedTotp !== null && !parsedTotp.ok ? parsedTotp.error : t('accounts.vault.incomplete'));
      return;
    }
    if (incomplete || sealTo === null) return;
    if (!engine.session.isFresh()) {
      clearSecrets();
      engine.signIn({ fresh: true });
      return;
    }
    try {
      const valueToSeal =
        kind === 'totp_seed'
          ? (selectedTotpEntry?.value ?? secretValue)
          : username.trim() !== ''
            ? packSignIn({ name: username, password: secretValue })
            : secretValue;
      const sealed = await sealVaultValue(sealTo.public_key, valueToSeal, {
        org_id: person.org_id,
        account_id: accountId,
        kind,
        origin: originTrimmed,
      });
      await setAct.act({
        account_id: accountId,
        kind,
        label: label.trim(),
        origin: originTrimmed,
        at: sealFor,
        sealed,
      });
    } catch (error) {
      setSealError(error instanceof Error ? error.message : t('accounts.vault.key_missing'));
    }
  };

  const placeNote =
    isRunnerOnly && firstOnlineRunner === undefined
      ? t('accounts.vault.place_none')
      : isRunnerOnly && placeKey === 'cloud'
        ? t('accounts.vault.place_runner_only')
        : selectedRunner?.health === 'off'
          ? t('accounts.vault.place_runner_off')
          : null;

  const secretError = sealError ?? (parsedTotp !== null && !parsedTotp.ok ? parsedTotp.error : undefined);

  return (
    <Modal
      open
      strict
      title={t('accounts.vault.modal_title')}
      closeLabel={words('answer.close')}
      onClose={() => {
        clearSecrets();
        onClose();
      }}
      anchor="vault-modal"
    >
      {accounts.length === 0 ? (
        <Empty icon="lock">{t('accounts.vault.no_accounts')}</Empty>
      ) : (
        <Col gap={12}>
          <Text size="small" tone="dim">
            {t('accounts.vault.modal_about')}
          </Text>
          {orgMissing ? <Note state="foul" title={t('accounts.vault.no_org')} /> : null}
          <Field label={t('accounts.vault.field.account')}>
            <Select
              options={accounts.map((account) => ({
                value: account.id,
                label: `${account.handle} (${account.place.name})`,
              }))}
              value={accountId}
              onChange={onAccountChange}
              closeLabel={words('answer.close')}
              anchor="vault-account"
            />
          </Field>
          <Field label={t('accounts.vault.field.kind')}>
            <Select
              options={vaultKindOptions.map((value) => ({ value, label: t(vaultKindWords[value]) }))}
              value={kind}
              onChange={onKindChange}
              closeLabel={words('answer.close')}
              anchor="vault-kind"
            />
          </Field>
          {kind === 'totp_seed' ? (
            <Note state="watch" title={t('accounts.vault.totp.guide_title')}>
              <Text size="small">{t('accounts.vault.totp.guide_body')}</Text>
            </Note>
          ) : null}
          <Field label={t('accounts.vault.field.place')}>
            <Select
              options={placeOptions}
              value={placeKey === '' ? null : placeKey}
              onChange={setPlaceKey}
              closeLabel={words('answer.close')}
              anchor="vault-place"
            />
          </Field>
          {placeNote !== null ? (
            <Note state="watch" title={placeNote} />
          ) : keyRead.state === 'loading' ? (
            <Text size="tiny" tone="faint">
              {t('accounts.vault.key_loading')}
            </Text>
          ) : keyRead.state === 'refused' ? (
            <RefusalNote refusal={keyRead.refusal} />
          ) : keyRead.state === 'failed' ? (
            <Note state="foul" title={t('accounts.vault.key_error')} />
          ) : sealTo === null ? (
            <Note state="watch" title={t('accounts.vault.key_missing')} />
          ) : null}
          <Field label={t('accounts.vault.field.label')}>
            <Input value={label} onChange={setLabel} maxLength={200} anchor="vault-label" />
          </Field>
          <Field
            label={t('accounts.vault.field.origin')}
            hint={t('accounts.vault.field.origin_hint')}
            error={originInvalid ? t('accounts.vault.origin_invalid') : undefined}
          >
            <Input
              value={origin}
              onChange={(next) => {
                setOriginTouched(true);
                setOrigin(next);
              }}
              type="url"
              mono
              autoComplete="off"
              anchor="vault-origin"
            />
          </Field>
          {kind === 'password' ? (
            <Field label={t('accounts.vault.field.username')} hint={t('accounts.vault.field.username_hint')}>
              <Input
                value={username}
                onChange={setUsername}
                maxLength={320}
                autoComplete="off"
                anchor="vault-username"
              />
            </Field>
          ) : null}
          <Field
            label={t(
              kind === 'totp_seed' ? 'accounts.vault.field.totp_secret' : 'accounts.vault.field.secret',
            )}
            hint={t(
              kind === 'totp_seed' ? 'accounts.vault.field.totp_hint' : 'accounts.vault.field.secret_hint',
            )}
            error={secretError}
          >
            <Col gap={8}>
              <Input
                value={secretValue}
                onChange={(next) => {
                  setSealError(null);
                  setSecretValue(next);
                  setMigrationIndex('0');
                }}
                secret
                mono
                autoComplete="off"
                anchor="vault-secret"
              />
              {kind === 'totp_seed' ? (
                <Row wrap gap={8}>
                  <QrFileButton
                    label={t('accounts.vault.totp.read_qr')}
                    anchor="vault-qr-file"
                    onRead={(text) => {
                      setSealError(null);
                      setSecretValue(text);
                      setMigrationIndex('0');
                    }}
                    onError={(message) => setSealError(message || t('accounts.vault.totp.qr_error'))}
                  />
                </Row>
              ) : null}
            </Col>
          </Field>
          {kind === 'totp_seed' && parsedTotp !== null && parsedTotp.ok ? (
            parsedTotp.entries.length > 1 ? (
              <Col gap={8}>
                <Note
                  state="sea"
                  title={t('accounts.vault.totp.migration_multi', { count: parsedTotp.entries.length })}
                />
                <Field label={t('accounts.vault.totp.migration_label')}>
                  <Select
                    options={parsedTotp.entries.map((entry, idx) => ({
                      value: String(idx),
                      label: entry.label,
                    }))}
                    value={migrationIndex}
                    onChange={setMigrationIndex}
                    closeLabel={words('answer.close')}
                    anchor="vault-migration-entry"
                  />
                </Field>
              </Col>
            ) : selectedTotpEntry !== null ? (
              <Text size="small" tone="dim">
                {t('accounts.vault.totp.valid', {
                  digits: selectedTotpEntry.digits,
                  period: selectedTotpEntry.period,
                })}
              </Text>
            ) : null
          ) : null}
          <Button
            label={t('accounts.vault.submit')}
            kind="primary"
            busy={setAct.isBusy}
            disabled={incomplete || setAct.whyNot !== null}
            reason={
              setAct.whyNot ??
              (orgMissing
                ? t('accounts.vault.no_org')
                : originInvalid
                  ? t('accounts.vault.origin_invalid')
                  : totpInvalid
                    ? parsedTotp?.ok === false
                      ? parsedTotp.error
                      : undefined
                    : (placeNote ?? (incomplete ? t('accounts.vault.incomplete') : undefined)))
            }
            anchor="vault-submit"
            call={{
              operation: 'browser.vault_set',
              input: { account_id: accountId, kind, label: label.trim(), origin: originTrimmed, at: sealFor },
            }}
            onPress={() => void submit()}
          />
          <ActAnswer act={setAct} label={t('accounts.vault.submit')} done={t('accounts.vault.stored')} />
        </Col>
      )}
    </Modal>
  );
}

export function VaultCard({
  vault,
  signInFromVault,
  onAdd,
}: {
  vault: ReadPages<DataOf<'main', 'browser.vault_list'>>;
  signInFromVault: boolean | null;
  onAdd: () => void;
}) {
  const { t, format } = useWords();
  const remove = useAct('browser.vault_remove', { refresh: ['browser.vault_list', ...accountRefresh] });
  const switchAct = useAct('settings.signin_switch_set', { refresh: ['settings.get'] });
  return (
    <Card
      title={t('accounts.vault.title')}
      level={3}
      actions={<Button label={t('accounts.store_secret')} size="small" icon="lock" onPress={onAdd} />}
    >
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('accounts.vault.about')}
        </Text>
        {signInFromVault === null ? null : (
          <Row wrap gap={12}>
            <Col gap={2}>
              <Text weight={600}>{t('accounts.vault.switch_label')}</Text>
              <Text size="small" tone="dim">
                {t(signInFromVault ? 'accounts.vault.switch_on' : 'accounts.vault.switch_off')}
              </Text>
            </Col>
            <ActButton
              act={switchAct}
              input={{ signin_from_vault: !signInFromVault }}
              label={t(signInFromVault ? 'accounts.vault.switch_turn_off' : 'accounts.vault.switch_turn_on')}
              done={t(signInFromVault ? 'accounts.vault.switch_done_off' : 'accounts.vault.switch_done_on')}
              kind="danger"
              size="small"
              anchor="signin-switch"
            />
          </Row>
        )}
        <ActAnswer act={remove} label={t('accounts.vault.remove')} done={t('accounts.vault.removed')} />
        <ListReading read={vault} empty={<Empty icon="lock">{t('accounts.vault.empty')}</Empty>}>
          {(items) => (
            <List label={t('accounts.vault.title')}>
              {items.map((entry, index) => (
                <ListRow
                  key={entry.id}
                  title={entry.label}
                  last={index === items.length - 1}
                  meta={
                    <Text size="small" tone="dim">
                      {[
                        t(vaultKindWords[entry.kind]),
                        entry.origin,
                        placeLabel(
                          entry.place,
                          entry.runner,
                          t('accounts.place.cloud'),
                          t('accounts.place.runner'),
                        ),
                        t('accounts.vault.set', { at: format.date(entry.set_at) }),
                        entry.last_used_at === null
                          ? t('accounts.vault.never_used')
                          : t('accounts.vault.used', { at: format.dateTime(entry.last_used_at) }),
                      ].join(' · ')}
                    </Text>
                  }
                  trail={
                    <Row wrap gap={8}>
                      <Chip state="plain">{t(vaultKindWords[entry.kind])}</Chip>
                      <ActButton
                        act={remove}
                        input={{ vault_entry_id: entry.id }}
                        label={t('accounts.vault.remove')}
                        name={t('accounts.vault.remove_one', { name: entry.label })}
                        size="small"
                        kind="danger"
                        elsewhere
                        anchor={`remove-vault-${entry.id}`}
                      />
                    </Row>
                  }
                />
              ))}
            </List>
          )}
        </ListReading>
      </Col>
    </Card>
  );
}
