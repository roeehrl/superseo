/** Assembled prompt (11 layers in order, by layer or plain text, safety layers always shown). 18b §2.4 & §8 row 9. */
import { isHidden, LevelPlaceholder, Reading } from '@superseo/screens/answer';
import { useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import { Card, Chip, Empty, List, ListRow, Note, Prose, Row, Stack, Tag, Text } from '@superseo/ui';
import { type AssembledPrompt, authorKindWords, emptyWhyWords } from './shared.ts';

type ReadLike<T> = Parameters<typeof Reading<T>>[0]['read'];

export function AssembledPromptCard({
  read,
  view,
  onSelectLayer,
}: {
  read: ReadLike<AssembledPrompt>;
  view: 'by_layer' | 'plain';
  onSelectLayer: (layerNumber: number) => void;
}) {
  const { t, format } = useWords();

  const buildPlainText = (prompt: AssembledPrompt) =>
    prompt.blocks
      .filter((block) => !isHidden(block.text) && (block.locked || typeof block.text === 'string'))
      .map((block) => {
        const header = `--- ${t('instructions.prompt.layer_badge', { layer: block.layer })}: ${block.name} ---`;
        const body = typeof block.text === 'string' ? block.text : '';
        return `${header}\n${body}`;
      })
      .join('\n\n');

  return (
    <Card
      level={2}
      title={t('instructions.prompt.title')}
      actions={
        read.state === 'ready' ? (
          <CopyButton text={buildPlainText(read.data)} label={t('instructions.prompt.copy')} />
        ) : undefined
      }
    >
      <Reading read={read}>
        {(prompt) => (
          <Stack gap={16}>
            <Text size="small" tone="dim">
              {t('instructions.prompt.tokens', {
                platform: format.number(prompt.tokens.platform),
                organization: format.number(prompt.tokens.organization),
                run: format.number(prompt.tokens.run),
                total: format.number(prompt.tokens.total),
              })}
            </Text>

            {prompt.blocks.length === 0 ? (
              <Empty>{t('instructions.prompt.no_blocks')}</Empty>
            ) : view === 'plain' ? (
              <Prose>{buildPlainText(prompt)}</Prose>
            ) : (
              <Stack gap={12}>
                {prompt.blocks.map((block) => {
                  const textValue = block.text;
                  const hiddenText = !block.locked && isHidden(textValue);
                  return (
                    <Card
                      key={`${block.layer}-${block.name}`}
                      level={3}
                      title={`${t('instructions.prompt.layer_badge', { layer: block.layer })} · ${block.name}`}
                      anchor={`layer-${block.layer}`}
                      actions={
                        <Row wrap gap={8}>
                          {block.locked ? (
                            <Chip state="magenta">{t('instructions.prompt.locked')}</Chip>
                          ) : null}
                          {block.version ? (
                            <>
                              <Tag>
                                {t('instructions.prompt.version', { version: block.version.version })}
                              </Tag>
                              <Tag>
                                {block.version.author.actor
                                  ? `${t(authorKindWords[block.version.author.kind])} · ${block.version.author.actor.name}`
                                  : t(authorKindWords[block.version.author.kind])}
                              </Tag>
                            </>
                          ) : null}
                        </Row>
                      }
                    >
                      <Stack gap={8}>
                        {hiddenText ? (
                          <LevelPlaceholder hidden={textValue} />
                        ) : (
                          <Prose>{typeof textValue === 'string' ? textValue : ''}</Prose>
                        )}

                        {block.items.length > 0 ? (
                          <List label={block.name}>
                            {block.items.map((item) => (
                              <ListRow
                                key={item.id}
                                title={item.text}
                                anchor={`block-${item.id}`}
                                meta={
                                  <Text size="small" tone="dim">
                                    {`v${item.version} · ${t(authorKindWords[item.from])}`}
                                  </Text>
                                }
                              />
                            ))}
                          </List>
                        ) : null}

                        {block.left_out.map((conflict) => (
                          <Note
                            key={conflict.item_id}
                            state="foul"
                            title={t('instructions.prompt.left_out', { against: conflict.against })}
                          >
                            <Text size="small">{conflict.text}</Text>
                          </Note>
                        ))}
                      </Stack>
                    </Card>
                  );
                })}
              </Stack>
            )}

            {prompt.empty.length === 0 ? null : (
              <Stack gap={8}>
                <Text size="small" weight={600}>
                  {t('instructions.prompt.empty_layers')}
                </Text>
                <List label={t('instructions.prompt.empty_layers')}>
                  {prompt.empty.map((item) => (
                    <ListRow
                      key={item.layer}
                      title={`${t('instructions.prompt.layer_badge', { layer: item.layer })} · ${item.name}`}
                      anchor={`layer-${item.layer}`}
                      onPress={() => onSelectLayer(item.layer)}
                      meta={
                        <Text size="small" tone="dim">
                          {`${item.holds} · ${t(emptyWhyWords[item.why])}`}
                        </Text>
                      }
                    />
                  ))}
                </List>
              </Stack>
            )}
          </Stack>
        )}
      </Reading>
    </Card>
  );
}
