import { createContext, type ReactNode, type Ref, useContext, useMemo } from 'react';
import {
  type GestureResponderEvent,
  type HostInstance,
  Text as NativeText,
  type TextStyle,
} from 'react-native';
import { useAnchor, useReadable } from '../anchor/context.tsx';
import { plainText, readThrough } from '../anchor/plain.ts';
import { face } from '../theme/fonts.ts';
import { useDirection, useTheme } from '../theme/ThemeProvider.tsx';
import { type Tone, toneColor } from '../theme/tone.ts';
import type { Face, StepName, Weight } from '../tokens/type.ts';
import { type WebProps, web } from '../web.ts';

export interface TextProps {
  children?: ReactNode;
  size?: StepName;
  tone?: Tone;
  weight?: Weight;
  face?: Face;
  align?: 'start' | 'center' | 'end';
  /** At most so many lines, and three dots after them. */
  lines?: number;
  /** A person may want to copy it. */
  selectable?: boolean;
  strike?: boolean;
  /** Takes the room that is left in a row, and can be cut there. */
  grow?: boolean;
  anchor?: string;
  id?: string;
}

/** What text inside text takes from it: a face on a phone is a file, so a weight has to know its face. */
interface Around {
  readonly face: Face;
  readonly weight: Weight;
}
const AroundText = createContext<Around | null>(null);

export interface BareTextProps extends TextProps {
  style?: TextStyle | undefined;
  role?: 'heading' | undefined;
  more?: WebProps | undefined;
  /** Not read as our own words. */
  outside?: boolean;
  drawn?: Ref<HostInstance> | undefined;
  /** Makes it a link. */
  press?: ((event: GestureResponderEvent) => void) | undefined;
}

/** For the pieces of this package alone. */
export function BareText({ children, size, tone, weight, align, lines, grow, ...rest }: BareTextProps) {
  const theme = useTheme();
  const turned = useDirection() === 'rtl';
  const around = useContext(AroundText);
  const inside: Around = useMemo(
    () => ({ face: rest.face ?? around?.face ?? 'text', weight: weight ?? around?.weight ?? 400 }),
    [rest.face, weight, around],
  );
  const step = size ?? (around === null ? 'body' : undefined);
  const style: TextStyle[] = [];
  if (around === null || rest.face !== undefined || weight !== undefined) {
    style.push(face(inside.face, inside.weight));
  }
  if (step !== undefined) style.push(theme.steps[step]);
  if (step === 'label') style.push({ textTransform: 'uppercase' });
  if (inside.face === 'mono' && around === null) style.push({ fontVariant: ['tabular-nums'] });
  if (tone !== undefined || around === null) style.push({ color: toneColor(theme.colors, tone ?? 'ink') });
  if (align !== undefined) style.push({ textAlign: align });
  // Our words begin where the page does, also those in another script. The words of others go by their own.
  else if (around === null && turned && rest.more?.dir === undefined) style.push({ textAlign: 'start' });
  if (rest.strike) style.push({ textDecorationLine: 'line-through' });
  if (grow) style.push({ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 });
  else if (around === null) style.push({ flexShrink: 1 });
  if (rest.style !== undefined) style.push(rest.style);

  const drawn = (
    <NativeText
      ref={rest.drawn}
      testID={rest.anchor}
      style={style}
      {...(lines === undefined ? {} : { numberOfLines: lines })}
      {...(rest.selectable === undefined ? {} : { selectable: rest.selectable })}
      {...(rest.role === undefined ? {} : { role: rest.role })}
      {...(rest.id === undefined ? {} : { nativeID: rest.id })}
      {...(rest.press === undefined ? {} : { onPress: rest.press, role: 'link', tabIndex: 0 })}
      {...web(rest.more ?? {})}
    >
      {children}
    </NativeText>
  );
  return <AroundText value={inside}>{drawn}</AroundText>;
}

/** Whether this is drawn inside other text. */
export const useInsideText = (): boolean => useContext(AroundText) !== null;

/** What the platform says: upright. What the world says is a `Voice`. */
export function Text(props: TextProps) {
  const { anchor, children } = props;
  const label = plainText(children);
  const { ref } = useAnchor({ anchor, label, kind: 'part' });
  // Text inside text is read with what is around it.
  const inside = useInsideText();
  useReadable(() => (inside || label === '' ? null : { kind: 'text', testId: anchor ?? null, text: label }));
  return <BareText {...props} drawn={ref} />;
}
readThrough(Text);

export interface HeadingProps {
  children: ReactNode;
  /** A page has one of level 1, which `PageHead` draws. */
  level: 1 | 2 | 3 | 4;
  /** Another step than the level's own. */
  size?: StepName;
  tone?: Tone;
  grow?: boolean;
  lines?: number;
  anchor?: string;
  id?: string;
}

/** A real heading of its level. Focus can be put on one, which is where a new screen begins. */
export function Heading({ children, level, size, ...rest }: HeadingProps) {
  const theme = useTheme();
  const label = plainText(children);
  const { ref } = useAnchor({ anchor: rest.anchor, label, kind: 'heading', level });
  const own: StepName =
    level === 1 ? (theme.width === 'phone' ? 'titlePhone' : 'title') : level === 2 ? 'heading' : 'body';
  const step = size ?? own;
  const shown = step === 'title' || step === 'titlePhone' || step === 'heading' || step === 'hero';
  return (
    <BareText
      {...rest}
      drawn={ref}
      size={step}
      face={shown ? 'title' : 'text'}
      weight={600}
      role="heading"
      more={{ 'aria-level': level, dataSet: { quiet: '' } }}
      {...(level === 4 && size === undefined ? { size: 'control' as const } : {})}
    >
      {children}
    </BareText>
  );
}
readThrough(Heading);

/** Capitals in the mono face: over a title, a block or a group of rows. It is no heading. */
export function Eyebrow(props: Omit<TextProps, 'size' | 'face'>) {
  return <Text tone="faint" weight={500} {...props} size="label" face="mono" />;
}
readThrough(Eyebrow);

/** A big figure. `hero` once on a screen at most. */
export function Display({ hero = false, ...rest }: Omit<TextProps, 'size' | 'face'> & { hero?: boolean }) {
  return <Text {...rest} size={hero ? 'hero' : 'figure'} face="title" weight={600} />;
}
readThrough(Display);

export function Strong({ children }: { children: ReactNode }) {
  return <Text weight={600}>{children}</Text>;
}
readThrough(Strong);

/** Figures, ids and names of operations. */
export function Mono(props: Omit<TextProps, 'face'>) {
  return <Text {...props} face="mono" />;
}
readThrough(Mono);
