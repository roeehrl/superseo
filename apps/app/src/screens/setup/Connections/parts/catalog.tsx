/** What is not connected yet, with what each would give. */

import { useWhyNot } from '@superseo/screens/data';
import { useEngine, useHold, useWords } from '@superseo/screens/define';
import { Button, Card, Col, Cols, Modal, SectionHead, Tag, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import type { Provider } from './connection.ts';
import { ConnectForm } from './credential.tsx';
import { kindWords } from './table.tsx';

export const catalogAnchor = 'catalog';
/** What a provider gives is a sentence each, so they are set apart and not joined with "and". */
const slash = ' · ';

export function ConnectDialog({ provider, onClose }: { provider: Provider; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  return (
    <Modal
      open
      strict
      title={t('connections.form.connect', { name: provider.name })}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="connect-form"
    >
      <ConnectForm provider={provider} />
    </Modal>
  );
}

function ProviderCard({ provider, onConnect }: { provider: Provider; onConnect: () => void }) {
  const { t } = useWords();
  const whyNot = useWhyNot('connection.connect');
  const { gives, unavailable, name } = provider;
  const lines = [
    ...(gives.reads.length === 0
      ? []
      : [{ key: 'reads', term: t('connections.catalog.reads'), text: gives.reads.join(slash) }]),
    ...(gives.writes.length === 0
      ? []
      : [
          {
            key: 'writes',
            term: t('connections.catalog.writes'),
            text: gives.writes.map(({ what }) => what).join(slash),
          },
        ]),
  ];
  return (
    <Card
      title={name}
      level={3}
      body="tight"
      anchor={`catalog-${provider.provider}`}
      actions={<Tag>{t(kindWords[provider.kind].name)}</Tag>}
      footer={
        unavailable === null ? (
          <Button
            label={t('connections.catalog.connect_name', { name })}
            size="small"
            icon="plug"
            disabled={whyNot !== null}
            reason={whyNot ?? undefined}
            onPress={onConnect}
          />
        ) : (
          <Text size="small" tone="dim">
            {unavailable}
          </Text>
        )
      }
    >
      <Col gap={8}>
        {lines.map(({ key, term, text }) => (
          <Col key={key} gap={2}>
            <Text size="tiny" tone="faint">
              {term}
            </Text>
            <Text size="small">{text}</Text>
          </Col>
        ))}
        {gives.gaps === null ? null : (
          <Text size="small" tone="dim">
            {gives.gaps}
          </Text>
        )}
      </Col>
    </Card>
  );
}

export function Catalog({ providers, empty }: { providers: readonly Provider[]; empty: ReactNode }) {
  const { t } = useWords();
  const [chosen, setChosen] = useState<Provider | null>(null);
  return (
    <Col gap={12} anchor={catalogAnchor} label={t('connections.catalog.title')}>
      <SectionHead title={t('connections.catalog.title')} />
      {providers.length === 0 ? (
        empty
      ) : (
        <Cols min={240} gap={12}>
          {providers.map((provider) => (
            <ProviderCard key={provider.provider} provider={provider} onConnect={() => setChosen(provider)} />
          ))}
        </Cols>
      )}
      {chosen === null ? null : <ConnectDialog provider={chosen} onClose={() => setChosen(null)} />}
    </Col>
  );
}
