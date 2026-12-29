/**
 * What every diagram stands on: the drawing in a window that scrolls, nearer and further, the choice of a node,
 * a picture of what is on screen, the legend, the source, and the same nodes and links as a table.
 */
import { type ReactNode, useRef, useState } from 'react';
import {
  type GestureResponderEvent,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  View,
} from 'react-native';
import { Button } from '../button/index.ts';
import { DataTable, type DataTableProps } from '../charts/DataTable.tsx';
import { Drawing, Framed, type Target, Targets, useWidth } from '../charts/Drawing.tsx';
import { pictureOf } from '../charts/picture.ts';
import { SurveyMark, type SurveyMarkProps, surveyText } from '../charts/SurveyMark.tsx';
import type { Shapes } from '../charts/shapes.ts';
import { InRow } from '../layout/across.tsx';
import { Text } from '../text/Text.tsx';
import { useDirection, useTheme } from '../theme/index.ts';
import { web } from '../web.ts';

export interface StageWords {
  nearer: string;
  further: string;
  /** To the size at which all of it is in the window, however small that is. */
  whole: string;
  save: string;
}

export interface StageProps {
  /** All that the drawing shows, in a sentence. */
  label: string;
  /** Where nothing is said, `diagram`. */
  anchor?: string | undefined;
  survey: SurveyMarkProps;
  /** Without the words the drawing cannot be brought nearer, as in a small version of it on another screen. */
  words?: StageWords | undefined;
  /** Is given the drawing on screen as the text of an SVG file, in the colours of the theme. */
  onSave?: ((picture: string) => void) | undefined;
  /** `words` is a line in the place of the drawing, for a phone (18a section 5). `table` shows the table instead. */
  form?: 'drawing' | 'words' | 'table' | undefined;
  /** Controlled zoom factor. When omitted, `Stage` manages zoom itself. */
  zoom?: number | undefined;
  /** Called when the user changes zoom using the nearer, whole, or further buttons. */
  onZoomChange?: ((zoom: number) => void) | undefined;
  legend?: ReactNode;
}

interface Drawn {
  shapes: Shapes;
  width: number;
  height: number;
  targets: readonly Target[];
  table: Omit<DataTableProps, 'caption' | 'shown'>;
}

/** A drawing opens no smaller than this, because its words could not be read. It then scrolls. */
const readable = 0.85;
/** One can go further away than that, for the shape of the whole. */
const furthest = readable / 2;
const most = 2.5;

export function Stage({
  label,
  anchor = 'diagram',
  survey,
  words,
  onSave,
  form = 'drawing',
  zoom: controlledZoom,
  onZoomChange,
  legend,
  shapes,
  width,
  height,
  targets,
  table,
}: StageProps & Drawn) {
  const theme = useTheme();
  const direction = useDirection();
  const [room, onLayout] = useWidth(width);
  // Null until somebody comes nearer or goes further.
  const [asked, setAsked] = useState<number | null>(null);
  if (form === 'words') {
    return (
      <Framed anchor={anchor} label={label}>
        <Text tone="dim">{label}</Text>
        <SurveyMark {...survey} />
      </Framed>
    );
  }
  const fits = Math.min(1, room / width);
  const least = Math.min(fits, furthest);
  const clamp = (to: number) => Math.max(least, Math.min(to, most));
  const zoom = controlledZoom !== undefined ? clamp(controlledZoom) : (asked ?? Math.max(readable, fits));
  const go = (to: number) => {
    const next = clamp(to);
    if (controlledZoom === undefined) setAsked(next);
    onZoomChange?.(next);
  };
  const fitWhole = () => {
    if (controlledZoom === undefined) setAsked(fits);
    onZoomChange?.(fits);
  };
  const save = () =>
    onSave?.(
      pictureOf(shapes, {
        width,
        height,
        theme,
        label,
        mirrored: direction === 'rtl',
        caption: surveyText(survey.from, survey.note),
      }),
    );
  return (
    <Framed anchor={anchor} label={label}>
      {form === 'table' ? null : (
        <>
          {words === undefined ? null : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
              <InRow>
                <Button
                  size="small"
                  label={words.nearer}
                  disabled={zoom >= most}
                  onPress={() => go(zoom * 1.25)}
                />
                <Button size="small" label={words.whole} disabled={zoom === fits} onPress={fitWhole} />
                <Button
                  size="small"
                  label={words.further}
                  disabled={zoom <= least}
                  onPress={() => go(zoom / 1.25)}
                />
                {onSave === undefined ? null : (
                  <Button size="small" icon="download" label={words.save} onPress={save} />
                )}
              </InRow>
            </View>
          )}
          <View onLayout={onLayout}>
            <Sideways label={label} room={room} content={width * zoom}>
              <View style={{ width: width * zoom, height: height * zoom }}>
                <Drawing shapes={shapes} width={width} height={height} zoom={zoom} label={label} />
                <Targets targets={targets} size={{ width, height }} zoom={zoom} />
              </View>
            </Sideways>
          </View>
          {legend}
        </>
      )}
      <DataTable caption={label} shown={form === 'table'} {...table} />
      <SurveyMark {...survey} />
    </Framed>
  );
}

/**
 * A drawing that is wider than its window. Many a system hides its own bar until something scrolls, so the drawing
 * has one that is always seen: it says that the drawing goes on, how far, and where one is, and can be dragged.
 */
function Sideways({
  label,
  room,
  content,
  children,
}: {
  label: string;
  room: number;
  content: number;
  children: ReactNode;
}) {
  const { colors, radius } = useTheme();
  const turned = useDirection() === 'rtl';
  const box = useRef<ScrollViewInstance>(null);
  const [from, setFrom] = useState(0);
  const rest = content - room;
  const cut = rest > 1;
  // From right to left a browser counts from the start, in negative numbers, and a phone counts from the left.
  const awayFromStart = (x: number) => (turned && Platform.OS !== 'web' ? rest - x : Math.abs(x));
  const goTo = ({ nativeEvent: { locationX } }: GestureResponderEvent) => {
    const along = Math.max(
      0,
      Math.min(rest, ((turned ? room - locationX : locationX) / room) * content - room / 2),
    );
    const x = !turned ? along : Platform.OS === 'web' ? -along : rest - along;
    box.current?.scrollTo({ x, animated: false });
  };
  return (
    <>
      <ScrollView
        ref={box}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={({ nativeEvent }) => setFrom(awayFromStart(nativeEvent.contentOffset.x))}
        // What scrolls has to be reached by the keys also where nothing inside it can be chosen.
        {...(cut ? { tabIndex: 0, role: 'group', 'aria-label': label } : {})}
        // By which the check of the gallery finds every one, whatever its anchor is.
        {...web({ dataSet: { stage: '' } })}
        contentContainerStyle={{ minWidth: '100%', justifyContent: 'center' }}
      >
        {children}
      </ScrollView>
      {cut ? (
        <View
          aria-hidden
          testID="diagram-goes-on"
          onStartShouldSetResponder={() => true}
          onResponderGrant={goTo}
          onResponderMove={goTo}
          style={{ paddingVertical: 4 }}
        >
          <View
            style={{
              height: 6,
              borderRadius: radius.round,
              backgroundColor: colors.wash2,
              pointerEvents: 'none',
            }}
          >
            <View
              style={{
                position: 'absolute',
                start: `${(100 * Math.min(from, rest)) / content}%`,
                width: `${(100 * room) / content}%`,
                height: 6,
                borderRadius: radius.round,
                backgroundColor: colors.ink3,
              }}
            />
          </View>
        </View>
      ) : null}
    </>
  );
}

/** A choice that the screen holds in its address, or that the drawing keeps by itself. */
export function useChoice(
  given: string | null | undefined,
  onChoose: ((id: string | null) => void) | undefined,
): [string | null, (id: string) => void] {
  const [own, setOwn] = useState<string | null>(null);
  const chosen = given === undefined ? own : given;
  return [
    chosen,
    (id) => {
      const next = chosen === id ? null : id;
      if (given === undefined) setOwn(next);
      onChoose?.(next);
    },
  ];
}

export interface Choosing {
  /** The chosen node. Left out, the drawing keeps the choice itself. */
  chosen?: string | null | undefined;
  /** A second press takes the choice back. */
  onChoose?: ((id: string | null) => void) | undefined;
}
