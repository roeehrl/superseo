/** The API tokens of the person's own scripts. A value is shown once, in the dialog that made it, and nowhere else. */
import {
  type LoginLevel,
  loginLevels,
  type MainRole,
  mainRoleReaches,
} from '@superseo/api-contract/manifest/access';
import { levelWord, needsRole, stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useRole, useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Code,
  Col,
  Empty,
  Field,
  Icon,
  Input,
  List,
  ListRow,
  Modal,
  Note,
  Radios,
  Text,
} from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';

const { useReadPages, useAct } = screenHooks('AgentLogins');

/** Chapter 24 section 4: a script that lives longer gets a new one. */
const mostDays = 90;
const levelAbout = {
  read_only: 'agentLogins.levels.about.read_only',
  operate: 'agentLogins.levels.about.operate',
  administer: 'agentLogins.levels.about.administer',
} as const satisfies Record<LoginLevel, string>;

type TokenField = 'label' | 'level' | 'expires_in_days';

/** The form, and in its place the value as soon as there is one. Nothing of it is left when the dialog closes. */
function NewToken({ onClose }: { onClose: () => void }) {
  const { t, format, locale } = useWords();
  const { words } = useEngine();
  const role = useRole();
  const isMountedRef = useRef(true);
  useHold('dialog', true);
  const [labelValue, setLabelValue] = useState('');
  const [levelValue, setLevelValue] = useState<LoginLevel>('read_only');
  const [daysValue, setDaysValue] = useState<number | undefined>(30);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<TokenField, string>>>({});
  const [made, setMade] = useState<{
    readonly label: string;
    readonly token: string | undefined;
    readonly expires_at: string;
  } | null>(null);
  const act = useAct('mcp.token_create', {
    forgets: true,
    forgetsAnswer: true,
    refresh: ['mcp.token_list'],
    onDone: (data) => {
      if (isMountedRef.current) {
        setMade({ label: data.label, token: data.token, expires_at: data.expires_at });
      }
    },
  });
  const closeAct = act.close;
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      closeAct();
    };
  }, [closeAct]);
  const { now } = act;
  useEffect(() => {
    if (now.state !== 'refused' || now.refusal.reason !== 'invalid' || now.refusal.field === undefined) {
      return;
    }
    const { field, next } = now.refusal;
    if (field === 'label' || field === 'level' || field === 'expires_in_days') {
      setFieldErrors((held) => ({ ...held, [field]: next?.text ?? words('form.wrong') }));
    }
  }, [now, words]);
  const clearFieldError = (field: TokenField) =>
    setFieldErrors((held) => {
      if (held[field] === undefined) return held;
      const { [field]: _, ...rest } = held;
      return rest;
    });
  const close = () => {
    setMade(null);
    closeAct();
    onClose();
  };
  const isKnownFieldError =
    now.state === 'refused' &&
    now.refusal.reason === 'invalid' &&
    (now.refusal.field === 'label' ||
      now.refusal.field === 'level' ||
      now.refusal.field === 'expires_in_days');
  return (
    <Modal
      open
      strict
      title={
        made === null ? t('agentLogins.tokens.new') : t('agentLogins.tokens.made', { label: made.label })
      }
      lead={made === null ? t('agentLogins.tokens.lead') : made.token && t('form.shown_once')}
      closeLabel={words('answer.close')}
      onClose={close}
      anchor="new-token"
      footer={
        made === null ? (
          <ActButton
            act={act}
            input={{ label: labelValue, level: levelValue, expires_in_days: daysValue ?? 0 }}
            label={t('agentLogins.tokens.make')}
            kind="ink"
            anchor="make-token"
            disabled={daysValue === undefined}
            reason={daysValue === undefined ? words('form.needed') : undefined}
            elsewhere
          />
        ) : (
          <Button label={t('agentLogins.tokens.done')} kind="ink" onPress={close} />
        )
      }
    >
      {made === null ? (
        <Col gap={16}>
          {isKnownFieldError ? null : <ActAnswer act={act} label={t('agentLogins.tokens.make')} />}
          <Field label={t('agentLogins.tokens.label')} error={fieldErrors.label}>
            <Input
              value={labelValue}
              onChange={(text) => {
                setLabelValue(text);
                clearFieldError('label');
              }}
              anchor="token-label"
              maxLength={120}
            />
          </Field>
          <Field label={t('agentLogins.tokens.level')} error={fieldErrors.level} group>
            <Radios
              value={levelValue}
              onChange={(next) => {
                setLevelValue(next);
                clearFieldError('level');
              }}
              options={loginLevels.map(({ key }) => {
                const isOver =
                  key === 'administer' && !mainRoleReaches((role ?? 'viewer') as MainRole, 'admin');
                const over = isOver
                  ? ('admin' as const)
                  : key === 'operate' && !mainRoleReaches((role ?? 'viewer') as MainRole, 'member')
                    ? ('member' as const)
                    : null;
                return {
                  value: key,
                  label: levelWord(locale, key),
                  detail: t(levelAbout[key]),
                  ...(over === null ? {} : { disabled: true, reason: needsRole(locale, over) }),
                };
              })}
            />
          </Field>
          <Field
            label={t('agentLogins.tokens.days')}
            hint={t('agentLogins.tokens.days_hint', { most: mostDays })}
            error={fieldErrors.expires_in_days}
          >
            <Input
              type="number"
              value={daysValue === undefined ? '' : String(daysValue)}
              onChange={(text) => {
                setDaysValue(/^\d+$/.test(text) ? Number(text) : undefined);
                clearFieldError('expires_in_days');
              }}
              unit={t('agentLogins.tokens.days_unit')}
              anchor="token-days"
            />
          </Field>
        </Col>
      ) : (
        <Col gap={12}>
          {made.token === undefined ? (
            <Note state="watch" title={t('agentLogins.tokens.lost')} anchor="token-lost" />
          ) : (
            <Code
              label={t('agentLogins.tokens.value')}
              secret
              action={<CopyButton text={made.token} label={t('agentLogins.tokens.copy')} />}
            >
              {made.token}
            </Code>
          )}
          <Text>{t('agentLogins.tokens.until', { until: format.date(made.expires_at) })}</Text>
        </Col>
      )}
    </Modal>
  );
}

type Token = DataOf<'main', 'mcp.token_list'>['items'][number];

export function Tokens() {
  const { t, format, locale } = useWords();
  const engine = useEngine();
  const whyNot = useWhyNot('mcp.token_create');
  const [isMaking, setMaking] = useState(false);
  const read = useReadPages('mcp.token_list', { limit: 20 }, { events: [] });
  const revoke = useAct('mcp.token_revoke', { refresh: ['mcp.token_list'] });
  /** The sign-in comes before the form, so that nothing typed is lost on the way. */
  const begin = () => (engine.session.isFresh() ? setMaking(true) : engine.signIn({ fresh: true }));
  const rowOf = (token: Token, last: boolean) => (
    <ListRow
      key={token.id}
      title={token.label}
      anchor={`token-${token.id}`}
      top
      last={last}
      lead={<Icon name="key" />}
      meta={
        <Col gap={2}>
          <Text size="small">
            {t('agentLogins.tokens.row', {
              level: levelWord(locale, token.level),
              until: format.date(token.expires_at),
            })}
          </Text>
          <Text size="small" tone="dim">
            {token.last_used_at === null
              ? t('agentLogins.tokens.unused')
              : t('agentLogins.tokens.used', { at: format.dateTime(token.last_used_at) })}
          </Text>
        </Col>
      }
      trail={
        token.state === 'active' ? (
          <ActButton
            act={revoke}
            elsewhere
            input={{ token_id: token.id }}
            label={t('agentLogins.tokens.revoke')}
            name={t('agentLogins.tokens.revoke_one', { label: token.label })}
            size="small"
            anchor={`revoke-${token.id}`}
          />
        ) : (
          <Chip>{stateWord(locale, 'api_tokens', token.state)}</Chip>
        )
      }
    />
  );
  return (
    <Card
      title={t('agentLogins.tokens.title')}
      body="flush"
      actions={
        <Button
          label={t('agentLogins.tokens.new')}
          icon="plus"
          size="small"
          anchor="token-new"
          disabled={whyNot !== null}
          reason={whyNot ?? undefined}
          onPress={begin}
        />
      }
      footer={<Text size="small">{t('agentLogins.tokens.hash')}</Text>}
    >
      <ActAnswer act={revoke} label={t('agentLogins.tokens.title')} done={t('agentLogins.tokens.revoked')} />
      <ListReading read={read} empty={<Empty icon="key">{t('agentLogins.tokens.none')}</Empty>}>
        {(items) => (
          <List label={t('agentLogins.tokens.title')}>
            {items.map((token, index) => rowOf(token, index === items.length - 1))}
          </List>
        )}
      </ListReading>
      {isMaking ? <NewToken onClose={() => setMaking(false)} /> : null}
    </Card>
  );
}
