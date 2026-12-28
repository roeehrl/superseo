/** Links checker and registered-product source editor for Onboard1Register (18a §7.2, §14 row 26). */
import type { Refusal } from '@superseo/api-contract/primitives';
import { ActAnswer, ActButton, ListReading, Reading, RefusalNote } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Icon,
  type IconName,
  Input,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';

const { useRead, useReadPages, useAct, useGo } = screenHooks('Onboard1Register');

export type CheckedLink = DataOf<'main', 'product.links_check'>['items'][number];

const routeKey = {
  api: 'onboard1Register.route.api',
  fetch: 'onboard1Register.route.fetch',
  github_app: 'onboard1Register.route.github_app',
  browser: 'onboard1Register.route.browser',
} as const;

const readStateKey = {
  pending: 'onboard1Register.registered.read_state.pending',
  reading: 'onboard1Register.registered.read_state.reading',
  read: 'onboard1Register.registered.read_state.read',
  failed: 'onboard1Register.registered.read_state.failed',
  needs_sign_in: 'onboard1Register.registered.read_state.needs_sign_in',
} as const;

const readStateTone = {
  pending: 'plain',
  reading: 'sea',
  read: 'fair',
  failed: 'foul',
  needs_sign_in: 'watch',
} as const;

function iconForKind(kind: 'site' | 'store_listing' | 'repository' | 'documents' | null): IconName {
  if (kind === 'repository') return 'branch';
  if (kind === 'store_listing') return 'store';
  if (kind === 'documents') return 'doc';
  return 'globe';
}

export function splitLinks(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

export function DraftLinksCard({
  name,
  onNameChange,
  draftInput,
  onDraftInputChange,
  links,
  checking,
  checkError,
  checkRefusal,
  onAddLinks,
  onRemoveLink,
}: {
  name: string;
  onNameChange: (next: string) => void;
  draftInput: string;
  onDraftInputChange: (next: string) => void;
  links: readonly CheckedLink[];
  checking: boolean;
  checkError: string | undefined;
  checkRefusal: Refusal | null;
  onAddLinks: (raw: string) => void;
  onRemoveLink: (index: number) => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const connectionsWay = go.way('Connections');
  return (
    <Card
      title={t('onboard1Register.exists.title')}
      level={2}
      note={t('onboard1Register.exists.note')}
      body="flush"
      footer={
        <>
          <Icon name="lock" size={14} tone="faint" />
          <Col grow>
            <Text size="small" tone="dim">
              {t('onboard1Register.links.private_note')}
            </Text>
          </Col>
          {connectionsWay.href !== undefined ? (
            <Link href={connectionsWay.href}>{t('onboard1Register.links.choose_repos')}</Link>
          ) : null}
        </>
      }
    >
      <Stack gap={0}>
        <Col gap={16} pad={16}>
          <Field label={t('onboard1Register.field.name')} hint={t('onboard1Register.field.name_hint')}>
            <Input
              anchor="field-name"
              value={name}
              onChange={onNameChange}
              placeholder={t('onboard1Register.field.name_placeholder')}
              onSubmit={() => {
                if (draftInput.trim() !== '') onAddLinks(draftInput);
              }}
            />
          </Field>
          <Field
            label={t('onboard1Register.field.links')}
            hint={t('onboard1Register.field.links_hint')}
            error={checkError}
          >
            <Row gap={8} align="center">
              <Col grow>
                <Input
                  anchor="field-links"
                  value={draftInput}
                  onChange={onDraftInputChange}
                  placeholder={t('onboard1Register.field.links_placeholder')}
                  type="url"
                  onSubmit={() => onAddLinks(draftInput)}
                />
              </Col>
              <Button
                label={checking ? t('onboard1Register.links.checking') : t('onboard1Register.links.add')}
                icon="plus"
                anchor="links-add"
                busy={checking}
                disabled={draftInput.trim() === '' || checking}
                call={{ operation: 'product.links_check', input: { links: splitLinks(draftInput) } }}
                onPress={() => onAddLinks(draftInput)}
              />
            </Row>
          </Field>
          <Text size="tiny" tone="faint">
            {t('onboard1Register.links.also_read')}
          </Text>
          {checkRefusal !== null ? <RefusalNote refusal={checkRefusal} /> : null}
        </Col>
        {links.length === 0 ? (
          <Col pad={16}>
            <Empty icon="link" anchor="source-row-0">
              {t('onboard1Register.links.empty')}
            </Empty>
          </Col>
        ) : (
          <List label={t('onboard1Register.exists.title')}>
            {links.map((item, index) => {
              const display = item.link?.url ?? item.given;
              const metaParts = [
                ...(item.link !== null ? [item.link.what, t(routeKey[item.link.read_route])] : []),
                ...(item.reason !== null ? [item.reason] : []),
              ];
              return (
                <ListRow
                  key={`${item.given}-${index}`}
                  anchor={`source-row-${index + 1}`}
                  top={!item.reachable}
                  last={index === links.length - 1}
                  lead={
                    <Icon
                      name={item.reachable ? iconForKind(item.link?.kind ?? null) : 'alert'}
                      size={16}
                      tone={item.reachable ? 'dim' : 'watch'}
                    />
                  }
                  title={display}
                  meta={metaParts.length > 0 ? metaParts.join(' · ') : undefined}
                  trail={
                    <Row gap={8}>
                      <Chip state={item.reachable ? 'fair' : 'watch'}>
                        {t(
                          item.reachable
                            ? 'onboard1Register.links.reachable'
                            : 'onboard1Register.links.not_found',
                        )}
                      </Chip>
                      <Button
                        label={t('onboard1Register.links.remove')}
                        name={t('onboard1Register.links.remove_one', { name: display })}
                        size="small"
                        kind="ghost"
                        icon="x"
                        anchor={`source-remove-${index + 1}`}
                        onPress={() => onRemoveLink(index)}
                      />
                    </Row>
                  }
                />
              );
            })}
          </List>
        )}
      </Stack>
    </Card>
  );
}

/** Shown after `product.register` returned `run_id: null` so the user can adjust sources via `source.add` / `source.remove`. */
export function RegisteredSourcesCard({ productId }: { productId: string }) {
  const { t } = useWords();
  const [url, setUrl] = useState('');
  const [lastAddedName, setLastAddedName] = useState('');
  const [lastRemovedName, setLastRemovedName] = useState('');
  const productRead = useRead('product.get', { product_id: productId }, { events: ['product.*'] });
  const sources = useReadPages(
    'source.list',
    { product_id: productId, limit: 50 },
    { events: ['product.*'] },
  );
  const add = useAct('source.add', {
    refresh: ['source.list', 'product.get'],
    onDone: (data) => {
      setLastAddedName(data.name || data.url || '');
      setUrl('');
    },
  });
  const remove = useAct('source.remove', {
    refresh: ['source.list', 'product.get'],
    onDone: (data) => {
      setLastRemovedName(data.source.name || data.source.url || '');
    },
  });

  return (
    <Stack gap={16}>
      <Reading read={productRead}>
        {(product) => (
          <Note
            state="watch"
            title={t('onboard1Register.registered.title', { name: product.name })}
            anchor="registered-note"
          >
            {product.state_reason ?? t('onboard1Register.registered.paused')}
          </Note>
        )}
      </Reading>
      <ActAnswer
        act={add}
        label={t('onboard1Register.registered.source_add')}
        done={t('onboard1Register.registered.source_added', { name: lastAddedName })}
      />
      <ActAnswer
        act={remove}
        label={t('onboard1Register.registered.source_remove')}
        done={t('onboard1Register.registered.source_removed', { name: lastRemovedName })}
      />
      <Card title={t('onboard1Register.exists.title')} level={2} body="flush">
        <Stack gap={0}>
          <Col pad={16} gap={8}>
            <Row gap={8} align="center">
              <Col grow>
                <Input
                  anchor="field-links"
                  value={url}
                  onChange={setUrl}
                  placeholder={t('onboard1Register.field.links_placeholder')}
                  type="url"
                />
              </Col>
              <ActButton
                act={add}
                input={{ product_id: productId, url: url.trim() }}
                label={t('onboard1Register.registered.source_add')}
                icon="plus"
                anchor="source-add"
                disabled={url.trim() === ''}
                elsewhere
              />
            </Row>
          </Col>
          <ListReading
            read={sources}
            empty={<Empty icon="link">{t('onboard1Register.registered.sources_empty')}</Empty>}
          >
            {(items) => (
              <List label={t('onboard1Register.exists.title')}>
                {items.map((source, index) => (
                  <ListRow
                    key={source.id}
                    anchor={`source-row-${index + 1}`}
                    last={index === items.length - 1}
                    lead={<Icon name={iconForKind(source.kind)} size={16} tone="dim" />}
                    title={source.url ?? source.name}
                    meta={
                      source.read_route !== null
                        ? `${source.what} · ${t(routeKey[source.read_route])}`
                        : source.what
                    }
                    trail={
                      <Row gap={8}>
                        <Chip state={readStateTone[source.read_state]}>
                          {t(readStateKey[source.read_state])}
                        </Chip>
                        <ActButton
                          act={remove}
                          input={{ source_id: source.id }}
                          label={t('onboard1Register.links.remove')}
                          name={t('onboard1Register.links.remove_one', { name: source.name })}
                          size="small"
                          kind="ghost"
                          icon="x"
                          anchor={`source-remove-${index + 1}`}
                          elsewhere
                        />
                      </Row>
                    }
                  />
                ))}
              </List>
            )}
          </ListReading>
        </Stack>
      </Card>
    </Stack>
  );
}
