import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { Unread, useAnchor, useReadable } from '../anchor/context.tsx';
import { BareText } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { darkCode } from '../tokens/colors.ts';
import { focusRing } from '../web.ts';

export type CodeKind = 'text' | 'key' | 'string' | 'comment' | 'name' | 'warning';
export interface CodePart {
  readonly kind: CodeKind;
  readonly text: string;
}

const token = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/** A value as indented JSON, in parts that can be coloured. */
export function jsonParts(value: unknown): CodePart[] {
  const text = JSON.stringify(value, null, 2) ?? '';
  const parts: CodePart[] = [];
  let from = 0;
  const plain = (to: number) => {
    if (to > from) parts.push({ kind: 'text', text: text.slice(from, to) });
  };
  for (const match of text.matchAll(token)) {
    plain(match.index);
    const [all, quoted, colon] = match;
    if (quoted === undefined) parts.push({ kind: 'name', text: all });
    else {
      parts.push({ kind: colon === undefined ? 'string' : 'key', text: quoted });
      if (colon !== undefined) parts.push({ kind: 'text', text: colon });
    }
    from = match.index + all.length;
  }
  plain(text.length);
  return parts;
}

export interface CodeProps {
  /** What it is: a screen reader says it, and a mark can be anchored to it. */
  label: string;
  children: string | readonly CodePart[];
  /** A terminal: dark by day too. */
  dark?: boolean;
  /** Shown once, or a secret: it is not published to an agent that looks at the page. */
  secret?: boolean;
  /** Higher than this it scrolls by itself. */
  maxHeight?: number;
  /** Over the code at its end, such as a button that copies it. */
  action?: ReactNode;
  anchor?: string;
}

export function Code(props: CodeProps) {
  return props.secret ? (
    <Unread>
      <Block {...props} />
    </Unread>
  ) : (
    <Block {...props} />
  );
}

function Block({ label, children, dark = false, maxHeight, action, anchor }: CodeProps) {
  const { colors, radius, steps } = useTheme();
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  const parts = typeof children === 'string' ? [{ kind: 'text' as const, text: children }] : children;
  useReadable(() => ({
    kind: 'text',
    testId: anchor ?? null,
    text: parts.map((part) => part.text).join(''),
  }));
  const paint: Record<CodeKind, string> = dark
    ? darkCode
    : {
        text: colors.ink,
        key: colors.magentaInk,
        string: colors.fair,
        comment: colors.ink3,
        name: colors.seaInk,
        warning: colors.watch,
      };
  const words = (
    <BareText
      size="small"
      face="mono"
      selectable
      style={{ color: paint.text, lineHeight: steps.body.lineHeight }}
    >
      {parts.map((part, place) => (
        <BareText key={place} style={{ color: paint[part.kind] }}>
          {part.text}
        </BareText>
      ))}
    </BareText>
  );
  return (
    <View
      ref={ref}
      testID={testID}
      role="group"
      aria-label={label}
      style={[
        {
          minWidth: 0,
          borderWidth: 1,
          borderRadius: radius.control,
          borderColor: dark ? darkCode.ground : colors.line,
          backgroundColor: dark ? darkCode.ground : colors.chart,
        },
        dark ? focusRing(darkCode.name) : {},
      ]}
    >
      {maxHeight === undefined ? (
        <View style={{ paddingVertical: 12, paddingHorizontal: 16 }}>{words}</View>
      ) : (
        <ScrollView
          tabIndex={0}
          aria-label={label}
          role="region"
          style={{ maxHeight }}
          contentContainerStyle={{ paddingVertical: 12, paddingHorizontal: 16 }}
        >
          {words}
        </ScrollView>
      )}
      {action === undefined ? null : <View style={{ position: 'absolute', top: 6, end: 6 }}>{action}</View>}
    </View>
  );
}
