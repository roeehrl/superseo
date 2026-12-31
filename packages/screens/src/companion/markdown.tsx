/**
 * Lightweight safe Markdown renderer for agent chat replies using `@superseo/ui` primitives.
 *
 * Uses styled `Text` instead of `<Heading>` landmarks so embedded replies never perturb page heading
 * hierarchy, and renders only safe relative (`/…`) or `http(s)://` links.
 */
import { Link, Mono, Panel, Row, Rule, Stack, Strong, Text, useTheme } from '@superseo/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';

interface CodeSegment {
  readonly kind: 'code';
  readonly value: string;
}

interface TextSegment {
  readonly kind: 'text';
  readonly value: string;
}

type Segment = CodeSegment | TextSegment;

/** Splits text on fenced code blocks (` ```lang?\n...\n``` `), tolerating an unclosed trailing fence while streaming. */
function splitFences(input: string): Segment[] {
  const segments: Segment[] = [];
  const fence = /```[^\n]*\n?([\s\S]*?)(?:```|$)/g;
  let last = 0;
  for (const match of input.matchAll(fence)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ kind: 'text', value: input.slice(last, start) });
    segments.push({ kind: 'code', value: (match[1] ?? '').replace(/\n$/, '') });
    last = start + match[0].length;
  }
  if (last < input.length) segments.push({ kind: 'text', value: input.slice(last) });
  return segments;
}

function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  return trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed);
}

/** Parses inline code, bold, safe markdown links, and italic spans without leaking raw syntax markers. */
function renderInline(input: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const token =
    /(`[^`\n]+`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\[([^\]\n]+)\]\(([^)\s]+)\)|(?<!\*)\*([^*\n]+?)\*(?!\*))/g;
  let last = 0;
  let idx = 0;
  for (const match of input.matchAll(token)) {
    const start = match.index ?? 0;
    if (start > last) out.push(input.slice(last, start));
    const whole = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (whole.startsWith('`') && whole.endsWith('`')) {
      out.push(
        <Mono key={key} size="small">
          {whole.slice(1, -1)}
        </Mono>,
      );
    } else if (match[2] !== undefined || match[3] !== undefined) {
      out.push(<Strong key={key}>{renderInline(match[2] ?? match[3] ?? '', key)}</Strong>);
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const label = match[4];
      const href = match[5];
      if (isSafeHref(href)) {
        out.push(
          <Link key={key} href={href}>
            {label}
          </Link>,
        );
      } else {
        out.push(label);
      }
    } else if (match[6] !== undefined) {
      out.push(
        <Text key={key} weight={500}>
          {renderInline(match[6], key)}
        </Text>,
      );
    } else {
      out.push(whole);
    }
    last = start + whole.length;
  }
  if (last < input.length) out.push(input.slice(last));
  return out;
}

interface ListItem {
  readonly marker: string;
  readonly text: string;
  readonly nested: boolean;
}

const headingLine = /^(#{1,6})\s+(.+)$/;
const ruleLine = /^\s*(?:---+|\*\*\*+)\s*$/;
const quoteLine = /^\s*>\s?(.*)$/;
const bulletLine = /^(\s*)[-*•]\s+(.+)$/;
const numberedLine = /^(\s*)(\d+[.)])\s+(.+)$/;

function TextBlocks({ value, keyPrefix }: { value: string; keyPrefix: string }) {
  const { colors } = useTheme();
  const lines = value.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? '';
    if (raw.trim() === '') {
      i += 1;
      continue;
    }
    const key = `${keyPrefix}-b${blockIdx++}`;

    if (ruleLine.test(raw)) {
      blocks.push(<Rule key={key} />);
      i += 1;
      continue;
    }

    const heading = headingLine.exec(raw.trim());
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      blocks.push(
        <Text key={key} size={heading[1].length <= 2 ? 'body' : 'prose'} weight={600} selectable>
          {renderInline(heading[2].trim(), key)}
        </Text>,
      );
      i += 1;
      continue;
    }

    if (quoteLine.test(raw)) {
      const quoted: string[] = [];
      while (i < lines.length) {
        const q = quoteLine.exec(lines[i] ?? '');
        if (q === null) break;
        quoted.push(q[1] ?? '');
        i += 1;
      }
      blocks.push(
        <View key={key} style={{ borderStartWidth: 2, borderColor: colors.line2, paddingStart: 12 }}>
          <Text size="prose" tone="dim" selectable>
            {renderInline(quoted.join('\n'), key)}
          </Text>
        </View>,
      );
      continue;
    }

    if (bulletLine.test(raw) || numberedLine.test(raw)) {
      const items: ListItem[] = [];
      while (i < lines.length) {
        const line = lines[i] ?? '';
        const bullet = bulletLine.exec(line);
        if (bullet?.[2] !== undefined) {
          items.push({
            marker: '•',
            text: bullet[2].trim(),
            nested: (bullet[1] ?? '').length >= 2,
          });
          i += 1;
          continue;
        }
        const numbered = numberedLine.exec(line);
        if (numbered?.[2] !== undefined && numbered[3] !== undefined) {
          items.push({
            marker: numbered[2],
            text: numbered[3].trim(),
            nested: (numbered[1] ?? '').length >= 2,
          });
          i += 1;
          continue;
        }
        break;
      }
      blocks.push(
        <Stack key={key} gap={4}>
          {items.map((item, idx) => (
            <View key={`${key}-li${idx}`} style={{ paddingStart: item.nested ? 12 : 0 }}>
              <Row gap={8} align="start">
                <View style={{ flexShrink: 0 }}>
                  <Mono size="small" tone="dim">
                    {item.marker}
                  </Mono>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text size="prose" selectable>
                    {renderInline(item.text, `${key}-li${idx}`)}
                  </Text>
                </View>
              </Row>
            </View>
          ))}
        </Stack>,
      );
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length) {
      const line = lines[i] ?? '';
      if (
        line.trim() === '' ||
        ruleLine.test(line) ||
        headingLine.test(line.trim()) ||
        quoteLine.test(line) ||
        bulletLine.test(line) ||
        numberedLine.test(line)
      ) {
        break;
      }
      paragraph.push(line);
      i += 1;
    }
    blocks.push(
      <Text key={key} size="prose" selectable>
        {renderInline(paragraph.join('\n'), key)}
      </Text>,
    );
  }

  return <Stack gap={8}>{blocks}</Stack>;
}

/** Renders agent chat replies as formatted prose with headings, lists, code blocks, bold, inline code, and links. */
export function MarkdownProse({ children, anchor }: { children: string; anchor?: string }) {
  const segments = splitFences(children);
  return (
    <View style={{ maxWidth: 640 }} {...(anchor === undefined ? {} : { testID: anchor })}>
      <Stack gap={8}>
        {segments.map((segment, idx) =>
          segment.kind === 'code' ? (
            <Panel key={`c-${idx}`} look="well">
              <Mono size="small" selectable>
                {segment.value}
              </Mono>
            </Panel>
          ) : (
            <TextBlocks key={`t-${idx}`} value={segment.value} keyPrefix={`t${idx}`} />
          ),
        )}
      </Stack>
    </View>
  );
}
