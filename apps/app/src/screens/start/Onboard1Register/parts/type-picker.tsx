/** Shared product type picker for Onboard1Register (chapter 18a section 7.2, chapter 08). */
import type { DataOf } from '@superseo/screens/define';
import { useWords } from '@superseo/screens/define';
import {
  AgentBadge,
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Icon,
  type IconName,
  Panel,
  Row,
  Rule,
  Stack,
  Text,
} from '@superseo/ui';

export type ProductType = NonNullable<DataOf<'main', 'product.links_check'>['likely_type']>;

const typeOptions = [
  {
    key: 'store_app',
    icon: 'store',
    nameKey: 'onboard1Register.type.store_app.name',
    aboutKey: 'onboard1Register.type.store_app.about',
    countedKey: 'onboard1Register.type.store_app.counted',
  },
  {
    key: 'browser_extension',
    icon: 'plug',
    nameKey: 'onboard1Register.type.browser_extension.name',
    aboutKey: 'onboard1Register.type.browser_extension.about',
    countedKey: 'onboard1Register.type.browser_extension.counted',
  },
  {
    key: 'desktop_plugin',
    icon: 'screen',
    nameKey: 'onboard1Register.type.desktop_plugin.name',
    aboutKey: 'onboard1Register.type.desktop_plugin.about',
    countedKey: 'onboard1Register.type.desktop_plugin.counted',
  },
  {
    key: 'open_source',
    icon: 'branch',
    nameKey: 'onboard1Register.type.open_source.name',
    aboutKey: 'onboard1Register.type.open_source.about',
    countedKey: 'onboard1Register.type.open_source.counted',
  },
  {
    key: 'appliance',
    icon: 'shield',
    nameKey: 'onboard1Register.type.appliance.name',
    aboutKey: 'onboard1Register.type.appliance.about',
    countedKey: 'onboard1Register.type.appliance.counted',
  },
  {
    key: 'business_platform',
    icon: 'building',
    nameKey: 'onboard1Register.type.business_platform.name',
    aboutKey: 'onboard1Register.type.business_platform.about',
    countedKey: 'onboard1Register.type.business_platform.counted',
  },
] as const satisfies readonly {
  key: ProductType;
  icon: IconName;
  nameKey: string;
  aboutKey: string;
  countedKey: string;
}[];

export function TypePicker({
  value,
  likelyType,
  likelyBecause,
  onChange,
}: {
  value: ProductType | null;
  likelyType: ProductType | null;
  likelyBecause: string | null;
  onChange: (next: ProductType | null) => void;
}) {
  const { t } = useWords();
  const isAuto = value === null;
  return (
    <Card title={t('onboard1Register.type.title')} level={2} note={t('onboard1Register.type.note')}>
      <Stack gap={12}>
        <Panel look={isAuto ? 'panel' : 'well'} anchor="type-auto" label={t('onboard1Register.type.auto')}>
          <Row gap={12} wrap>
            <Icon name={isAuto ? 'approve' : 'compass'} size={16} tone={isAuto ? 'magenta' : 'dim'} />
            <Col gap={2} grow>
              <Text weight={600}>{t('onboard1Register.type.auto')}</Text>
              <Text size="small" tone="dim">
                {t('onboard1Register.type.auto_about')}
              </Text>
            </Col>
            <AgentBadge name={t('onboard1Register.type.auto')} short="Le" size="medium" beside />
            <Button
              label={t('onboard1Register.type.auto')}
              size="small"
              kind={isAuto ? 'ink' : 'plain'}
              pressed={isAuto}
              onPress={() => onChange(null)}
            />
          </Row>
        </Panel>

        <Row gap={12} align="center">
          <Col grow>
            <Rule />
          </Col>
          <Text size="tiny" tone="faint">
            {t('onboard1Register.type.or_choose')}
          </Text>
          <Col grow>
            <Rule />
          </Col>
        </Row>

        <Cols min={240} gap={12}>
          {typeOptions.map((option) => {
            const selected = value === option.key;
            const likely = likelyType === option.key;
            return (
              <Panel
                key={option.key}
                look={selected ? 'panel' : 'well'}
                gap={8}
                anchor={`type-${option.key}`}
                label={t(option.nameKey)}
              >
                <Row gap={8} wrap>
                  <Icon
                    name={selected ? 'approve' : option.icon}
                    size={16}
                    tone={selected ? 'magenta' : 'dim'}
                  />
                  <Col grow>
                    <Text weight={600}>{t(option.nameKey)}</Text>
                  </Col>
                  {likely ? <Chip state="sea">{t('onboard1Register.type.likely')}</Chip> : null}
                </Row>
                <Text size="small" tone="dim">
                  {t(option.aboutKey)}
                </Text>
                <Text size="tiny" tone="faint">
                  {likely && likelyBecause !== null ? likelyBecause : t(option.countedKey)}
                </Text>
                <Row>
                  <Button
                    label={t(option.nameKey)}
                    size="small"
                    kind={selected ? 'ink' : 'plain'}
                    pressed={selected}
                    onPress={() => onChange(option.key)}
                  />
                </Row>
              </Panel>
            );
          })}
        </Cols>
      </Stack>
    </Card>
  );
}
