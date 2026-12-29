/** What is not connected yet, with what each would give. */

import { useWhyNot } from '@superseo/screens/data';
import { useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Col,
  Cols,
  Heading,
  InRow,
  Modal,
  SectionHead,
  Tag,
  Text,
  useAnchor,
  useTheme,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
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
  const { colors, radius } = useTheme();
  const whyNot = useWhyNot('connection.connect');
  const { gives, unavailable, name } = provider;
  const { ref, testID } = useAnchor({
    anchor: `catalog-${provider.provider}`,
    label: name,
    kind: 'part',
  });
  const isAutomatic = provider.provider === 'customer_site';
  const uniqueWrites = [...new Set(gives.writes.map(({ what }) => what))];
  const lines = [
    ...(gives.reads.length === 0
      ? []
      : [{ key: 'reads', term: t('connections.catalog.reads'), text: gives.reads.join(slash) }]),
    ...(uniqueWrites.length === 0
      ? []
      : [
          {
            key: 'writes',
            term: t('connections.catalog.writes'),
            text: uniqueWrites.join(slash),
          },
        ]),
  ];
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        flex: 1,
        minWidth: 0,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.control,
        backgroundColor: colors.card,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
          paddingVertical: 12,
          paddingHorizontal: 16,
          borderBottomWidth: 1,
          borderColor: colors.line,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Heading level={3} size="body">
            {name}
          </Heading>
        </View>
        <View style={{ flexShrink: 0 }}>
          <InRow>
            <Tag>{t(kindWords[provider.kind].name)}</Tag>
          </InRow>
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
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
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          paddingVertical: 8,
          paddingHorizontal: 16,
          borderTopWidth: 1,
          borderColor: colors.line,
        }}
      >
        <InRow>
          {isAutomatic ? (
            <Text size="small" tone="dim">
              {t('connections.catalog.automatic')}
            </Text>
          ) : unavailable === null ? (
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
          )}
        </InRow>
      </View>
    </View>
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
