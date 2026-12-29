/** Vault entries list, client-sealed secret modal, remove entry, and platform sign-in switch. */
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
import { useState } from 'react';
import { sealVaultValue } from './seal.ts';
import {
  type Account,
  accountRefresh,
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

export function VaultModal({
  accounts,
  runners,
  onClose,
}: {
  accounts: readonly Account[];
  runners: readonly RunnerRow[];
  onClose: () => void;
}) {
  const { t } = useWords();
  const engine = useEngine();
  const { words } = engine;
  const person = usePerson();
  useHold('dialog', true);

  const activeRunners = runners.filter(({ health }) => health === 'online' || health === 'off');
  const firstOnlineRunner = activeRunners.find(({ health }) => health === 'online');
  const defaultPlaceFor = (account: Account | undefined) =>
    account?.runs_on === 'runner_only' ? (firstOnlineRunner?.id ?? '') : 'cloud';

  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [kind, setKind] = useState<'password' | 'totp_seed'>('password');
  const [label, setLabel] = useState('');
  const [origin, setOrigin] = useState('');
  const [placeKey, setPlaceKey] = useState(() => defaultPlaceFor(accounts[0]));
  const [secretValue, setSecretValue] = useState('');
  const [sealError, setSealError] = useState<string | null>(null);

  const isDirty = label.trim() !== '' || origin.trim() !== '' || secretValue !== '';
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

  const setAct = useAct('browser.vault_set', {
    refresh: ['browser.vault_list', ...accountRefresh],
    forgets: true,
    onDone: () => {
      setSecretValue('');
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
  const orgMissing = person.org_id === null;
  const incomplete =
    accountId === '' ||
    label.trim() === '' ||
    originTrimmed === '' ||
    originInvalid ||
    secretValue === '' ||
    placeInvalid ||
    orgMissing ||
    sealTo === null;

  const onAccountChange = (nextId: string) => {
    setAccountId(nextId);
    const nextAccount = accounts.find((account) => account.id === nextId);
    if (nextAccount?.runs_on === 'runner_only' && placeKey === 'cloud') {
      setPlaceKey(firstOnlineRunner?.id ?? '');
    }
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
    if (incomplete || sealTo === null) return;
    if (!engine.session.isFresh()) {
      setSecretValue('');
      engine.signIn({ fresh: true });
      return;
    }
    try {
      const sealed = await sealVaultValue(sealTo.public_key, secretValue, {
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

  return (
    <Modal
      open
      strict
      title={t('accounts.vault.modal_title')}
      closeLabel={words('answer.close')}
      onClose={() => {
        setSecretValue('');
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
              onChange={setKind}
              closeLabel={words('answer.close')}
              anchor="vault-kind"
            />
          </Field>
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
              onChange={setOrigin}
              type="url"
              mono
              autoComplete="off"
              anchor="vault-origin"
            />
          </Field>
          <Field
            label={t('accounts.vault.field.secret')}
            hint={t('accounts.vault.field.secret_hint')}
            error={sealError ?? undefined}
          >
            <Input
              value={secretValue}
              onChange={setSecretValue}
              secret
              mono
              autoComplete="off"
              anchor="vault-secret"
            />
          </Field>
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
