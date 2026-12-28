/** Assembled prompt (11 layers in order, by layer or plain text, safety layers always shown). 18b §2.4 & §8 row 9. */
import { isHidden, LevelPlaceholder, Reading } from '@superseo/screens/answer';
import { useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import { Button, Card, Chip, Empty, List, ListRow, Note, Prose, Row, Stack, Tag, Text } from '@superseo/ui';
import { type AssembledPrompt, authorKindWords, emptyWhyWords } from './shared.ts';

type ReadLike<T> = Parameters<typeof Reading<T>>[0]['read'];
type Block = AssembledPrompt['blocks'][number];
type EmptyLayer = AssembledPrompt['empty'][number];

const allLayerNumbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

const defaultLayerNameKeys = {
  1: 'instructions.prompt.layer_name.1',
  2: 'instructions.prompt.layer_name.2',
  3: 'instructions.prompt.layer_name.3',
  4: 'instructions.prompt.layer_name.4',
  5: 'instructions.prompt.layer_name.5',
  6: 'instructions.prompt.layer_name.6',
  7: 'instructions.prompt.layer_name.7',
  8: 'instructions.prompt.layer_name.8',
  9: 'instructions.prompt.layer_name.9',
  10: 'instructions.prompt.layer_name.10',
  11: 'instructions.prompt.layer_name.11',
} as const;

function mergeBlocks(blocks: readonly Block[], layerNameOf: (layer: number) => string): Map<number, Block> {
  const merged = new Map<number, Block>();
  for (const block of blocks) {
    const existing = merged.get(block.layer);
    if (existing === undefined) {
      merged.set(block.layer, {
        ...block,
        name: block.name || layerNameOf(block.layer),
        items: [...block.items],
        left_out: [...block.left_out],
      });
      continue;
    }
    const existingText = typeof existing.text === 'string' ? existing.text.trim() : '';
    const nextText = typeof block.text === 'string' ? block.text.trim() : '';
    const combinedText =
      isHidden(existing.text) && !block.locked
        ? existing.text
        : isHidden(block.text) && !block.locked
          ? block.text
          : [existingText, nextText].filter(Boolean).join('\n\n');
    const seenIds = new Set(existing.items.map((i) => i.id));
    const uniqueItems = [...existing.items, ...block.items.filter((i) => !seenIds.has(i.id))];
    const seenConflicts = new Set(existing.left_out.map((c) => c.item_id));
    const uniqueConflicts = [
      ...existing.left_out,
      ...block.left_out.filter((c) => !seenConflicts.has(c.item_id)),
    ];
    merged.set(block.layer, {
      ...existing,
      locked: existing.locked || block.locked,
      tokens: existing.tokens + block.tokens,
      text: combinedText,
      items: uniqueItems,
      left_out: uniqueConflicts,
    });
  }
  return merged;
}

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
  const layerNameOf = (layer: number) =>
    layer in defaultLayerNameKeys
      ? t(defaultLayerNameKeys[layer as keyof typeof defaultLayerNameKeys])
      : t('instructions.prompt.layer_badge', { layer });

  const buildPlainText = (prompt: AssembledPrompt) => {
    const merged = mergeBlocks(prompt.blocks, layerNameOf);
    return [...merged.values()]
      .sort((a, b) => a.layer - b.layer)
      .filter((block) => !isHidden(block.text) && (block.locked || typeof block.text === 'string'))
      .map((block) => {
        const header = `--- ${t('instructions.prompt.layer_badge', { layer: block.layer })}: ${block.name} ---`;
        const body = typeof block.text === 'string' ? block.text : '';
        return `${header}\n${body}`;
      })
      .join('\n\n');
  };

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
        {(prompt) => {
          const merged = mergeBlocks(prompt.blocks, layerNameOf);
          const emptyByLayer = new Map<number, EmptyLayer>(prompt.empty.map((e) => [e.layer, e]));
          const allLayers = allLayerNumbers.map((num) => ({
            number: num,
            block: merged.get(num) ?? null,
            empty: emptyByLayer.get(num) ?? null,
          }));
          const hasAnyContent = merged.size > 0 || prompt.empty.length > 0;

          return (
            <Stack gap={16}>
              <Text size="small" tone="dim">
                {t('instructions.prompt.tokens', {
                  platform: format.number(prompt.tokens.platform),
                  organization: format.number(prompt.tokens.organization),
                  run: format.number(prompt.tokens.run),
                  total: format.number(prompt.tokens.total),
                })}
              </Text>

              {hasAnyContent ? (
                <Row wrap gap={6}>
                  {allLayers.map(({ number, block }) => (
                    <Button
                      key={`strip-${number}`}
                      size="small"
                      kind={block !== null ? (block.locked ? 'primary' : 'plain') : 'ghost'}
                      label={t('instructions.prompt.layer_short', { layer: number })}
                      onPress={() => onSelectLayer(number)}
                    />
                  ))}
                </Row>
              ) : null}

              {!hasAnyContent ? (
                <Empty>{t('instructions.prompt.no_blocks')}</Empty>
              ) : view === 'plain' ? (
                <Prose>{buildPlainText(prompt)}</Prose>
              ) : (
                <Stack gap={12}>
                  {allLayers.map(({ number, block, empty }) => {
                    if (block === null) {
                      const layerName = empty?.name ?? layerNameOf(number);
                      const whyText = empty
                        ? t(emptyWhyWords[empty.why])
                        : t('instructions.prompt.empty_why.not_written');
                      return (
                        <Card
                          key={`empty-${number}`}
                          level={3}
                          title={`${t('instructions.prompt.layer_badge', { layer: number })} · ${layerName}`}
                          anchor={`layer-${number}`}
                          actions={
                            <Button
                              size="small"
                              kind="ghost"
                              label={t('instructions.prompt.layer_badge', { layer: number })}
                              onPress={() => onSelectLayer(number)}
                            />
                          }
                        >
                          <Text size="small" tone="faint">
                            {empty ? `${empty.holds} · ${whyText}` : whyText}
                          </Text>
                        </Card>
                      );
                    }

                    const textValue = block.text;
                    const hiddenText = !block.locked && isHidden(textValue);
                    const showItemsOnly = !hiddenText && block.items.length > 0;
                    return (
                      <Card
                        key={`layer-${block.layer}`}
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
                          ) : showItemsOnly ? null : (
                            <Prose>{typeof textValue === 'string' ? textValue : ''}</Prose>
                          )}

                          {showItemsOnly ? (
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
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
