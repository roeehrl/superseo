import { useEffect, useRef } from 'react';
import { Animated, type HostInstance, View } from 'react-native';
import { useStaysFree } from '#platform/Overlay.tsx';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { usePulse } from '../people/people.tsx';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { BareText } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { touchTarget } from '../tokens/space.ts';
import { focusRing } from '../web.ts';

export interface AgentBarAct extends PressProps {
  readonly key: string;
  /** "Stop showing", "Clear", "Show it now". */
  readonly label: string;
  readonly icon?: IconName;
  /** It is on its way. */
  readonly busy?: boolean;
}

export interface AgentBarProps {
  /** The agent, by the name its login has. */
  name: string;
  /** "is showing you the draft it just saved" */
  sentence: string;
  /** What it called last. */
  detail?: string | undefined;
  /** It waits, because the person holds edits or a dialog: the sentence says so, and nothing pulses. */
  held?: boolean;
  /** An agent that administers the platform. The bar is then not the blue of a customer's agent. */
  administering?: boolean;
  acts: readonly AgentBarAct[];
  /** How high it is, for the `OverlayInset` around the page. */
  onHeight?: (height: number) => void;
  anchor?: string;
}

/**
 * Over the whole page while a coding agent is linked to it (18b section 4.6). It is part of the shell and never
 * of the page, no dialog covers it, and it is drawn by us: an agent cannot take it away. It is full of colour while
 * the agent shows something, and plain with a line of that colour under it while it waits.
 */
export function AgentBar({
  name,
  sentence,
  detail,
  held = false,
  administering = false,
  acts,
  onHeight,
  anchor,
}: AgentBarProps) {
  const { colors, width } = useTheme();
  const phone = width === 'phone';
  const own = administering ? colors.administering : colors.sea;
  const ground = held ? colors.card : own;
  const ink = held ? colors.ink : administering ? colors.onAdministering : colors.onSea;
  const edge = held ? colors.line2 : ink;
  const box = useRef<HostInstance>(null);
  useStaysFree(box);
  const gone = useRef(onHeight);
  useEffect(() => {
    gone.current = onHeight;
  });
  // When the bar goes, the dialogs have the whole window again.
  useEffect(() => () => gone.current?.(0), []);
  return (
    <View
      ref={box}
      role="region"
      aria-label={name}
      testID={anchor}
      onLayout={(event) => onHeight?.(event.nativeEvent.layout.height)}
      style={[
        {
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 12,
          rowGap: 4,
          minHeight: 36,
          paddingVertical: held ? 4 : 6,
          paddingHorizontal: 16,
          backgroundColor: ground,
          borderColor: own,
          borderBottomWidth: held ? 2 : 0,
        },
        // The page's own ring is the blue of this ground.
        held ? {} : focusRing(ink),
      ]}
    >
      <View
        role="status"
        aria-live="polite"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: phone ? '100%' : 0,
          minWidth: 0,
        }}
      >
        {held ? <Icon name="pause" size={12} color={administering ? ink : own} /> : <Beat color={ink} />}
        <BareText size="control" style={{ color: ink }}>
          <BareText weight={600}>{name}</BareText> {sentence}
        </BareText>
        {detail === undefined || phone ? null : (
          <BareText size="tiny" face="mono" lines={1} style={{ color: ink }}>
            {detail}
          </BareText>
        )}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {acts.map(({ key, icon, busy = false, disabled, ...act }) => (
          <BarePress
            key={key}
            {...act}
            says
            disabled={disabled || busy}
            busy={busy || undefined}
            style={({ hovered, pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              minHeight: phone ? touchTarget : 24,
              paddingHorizontal: phone ? 16 : 8,
              borderWidth: hovered || pressed ? 2 : 1,
              margin: hovered || pressed ? -1 : 0,
              borderColor: edge,
              borderRadius: 6,
              borderStyle: disabled || busy ? 'dashed' : 'solid',
            })}
          >
            {() => (
              <>
                {icon ? <Icon name={icon} size={12} color={ink} /> : null}
                <BareText size={phone ? 'prose' : 'small'} weight={500} lines={1} style={{ color: ink }}>
                  {act.label}
                </BareText>
              </>
            )}
          </BarePress>
        ))}
      </View>
    </View>
  );
}

function Beat({ color }: { color: string }) {
  const opacity = usePulse();
  return (
    <View
      aria-hidden
      style={{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
    >
      <Animated.View
        style={{
          position: 'absolute',
          width: 14,
          height: 14,
          borderRadius: 7,
          borderWidth: 1.5,
          borderColor: color,
          opacity,
        }}
      />
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
    </View>
  );
}
