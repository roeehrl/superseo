/** The tree of a run and the tree of the agents (17 section 5). */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { movingKeys, rowMark } from '#platform/keys.ts';
import { useAnchor } from '../anchor/context.tsx';
import { textWidth } from '../charts/text.ts';
import { Icon } from '../icons/Icon.tsx';
import { AgentBadge } from '../people/people.tsx';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { reach } from '../press/reach.ts';
import { Dot } from '../state/marks.tsx';
import { BareText, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { type State, stateColors } from '../theme/tone.ts';
import { touchTarget } from '../tokens/space.ts';
import { web } from '../web.ts';

export interface TreeNode {
  readonly key: string;
  /** The name of a tool, an agent or a step. */
  readonly label: string;
  readonly detail?: string | undefined;
  /** Left out, or `fair`: it is done, and has a check. Any other state prints its word. */
  readonly state?: State;
  /** The state in a word: "Done", "Failed", "Waits for a yes". */
  readonly stateLabel: string;
  /** How long it took, formatted. */
  readonly took?: string | undefined;
  /** When it ran, from 0 to 1 of the whole run. */
  readonly from?: number;
  readonly to?: number;
  readonly children?: readonly TreeNode[];
  readonly anchor?: string;
}

export interface RunTreeProps {
  label: string;
  nodes: readonly TreeNode[];
  selected?: string | undefined;
  onOpen?: (key: string) => void;
}

interface Line {
  readonly node: TreeNode;
  readonly level: number;
  /** For each level above it, whether that branch goes on under it. */
  readonly goesOn: readonly boolean[];
  readonly last: boolean;
}

/** A tree as the rows it is drawn in. */
export function treeLines(nodes: readonly TreeNode[], goesOn: readonly boolean[] = []): Line[] {
  return nodes.flatMap((node, place) => {
    const last = place === nodes.length - 1;
    return [
      { node, level: goesOn.length, goesOn, last },
      ...treeLines(node.children ?? [], [...goesOn, !last]),
    ];
  });
}

const step = 16;

/** Each step of a run, under the one that started it, with when it ran beside it. */
export function RunTree({ label, nodes, selected, onOpen }: RunTreeProps) {
  const { steps } = useTheme();
  const lines = treeLines(nodes);
  // The bars are read against one axis, so what stands after them is as wide in every row, also where it is empty.
  const widths = lines.map(({ node: { took = '' } }) =>
    textWidth(took, { size: steps.tiny.fontSize, face: 'mono' }),
  );
  const ends: Ends = {
    took: Math.ceil(Math.max(0, ...widths)),
    timed: lines.some(({ node }) => node.from !== undefined && node.to !== undefined),
  };
  return (
    <View role="list" aria-label={label} {...movingKeys('row')}>
      {lines.map((line) => (
        <TreeRow key={line.node.key} {...line} on={line.node.key === selected} onOpen={onOpen} ends={ends} />
      ))}
    </View>
  );
}

/** What every row keeps free at its end. */
interface Ends {
  /** The width of the longest time. */
  readonly took: number;
  /** Whether any of them has a bar. */
  readonly timed: boolean;
}

function TreeRow({
  node,
  level,
  goesOn,
  last,
  on,
  onOpen,
  ends,
}: Line & { on: boolean; onOpen: RunTreeProps['onOpen']; ends: Ends }) {
  const theme = useTheme();
  const { colors } = theme;
  const phone = theme.width === 'phone';
  const { ref, testID } = useAnchor({ anchor: node.anchor, label: node.label, kind: 'part' });
  const { from, to, state = 'fair' } = node;
  const done = state === 'fair';
  const { mark, ink } = stateColors(colors, state);
  const word = done ? null : (
    <BareText size="small" weight={500} lines={1} style={{ color: ink, flexShrink: 0 }}>
      {node.stateLabel}
    </BareText>
  );
  const detail =
    node.detail === undefined ? null : (
      <BareText size="small" tone="dim" lines={phone ? 2 : 1}>
        {node.detail}
      </BareText>
    );
  // A phone has no room for all of it in one line.
  const under = phone && (word !== null || detail !== null);
  const name = (
    <BareText size="small" face="mono" lines={1} weight={on ? 500 : 400}>
      {node.label}
    </BareText>
  );
  return (
    <View
      ref={ref}
      testID={testID}
      role="listitem"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: phone ? touchTarget : 32,
        paddingEnd: 12,
        borderBottomWidth: 1,
        borderColor: colors.line,
        backgroundColor: on ? colors.seaWash : 'transparent',
        minWidth: 0,
      }}
    >
      <View
        aria-hidden
        style={{ flexDirection: 'row', alignSelf: 'stretch', flexShrink: 0, paddingStart: 8 }}
      >
        {goesOn.slice(1).map((more, place) => (
          <View key={place} style={{ width: step }}>
            {more ? (
              <View
                style={{
                  position: 'absolute',
                  start: 6,
                  top: 0,
                  bottom: 0,
                  width: 1,
                  backgroundColor: colors.line2,
                }}
              />
            ) : null}
          </View>
        ))}
        {level === 0 ? null : (
          <View style={{ width: step }}>
            <View
              style={{
                position: 'absolute',
                start: 6,
                top: 0,
                bottom: last ? '50%' : 0,
                width: 1,
                backgroundColor: colors.line2,
              }}
            />
            <View
              style={{
                position: 'absolute',
                start: 6,
                top: '50%',
                width: 8,
                height: 1,
                backgroundColor: colors.line2,
              }}
            />
          </View>
        )}
      </View>
      {done ? (
        <View role="img" aria-label={node.stateLabel}>
          <Icon name="check" size={12} tone="fair" />
        </View>
      ) : (
        // Its word stands in the row.
        <View style={{ width: 12, alignItems: 'center' }}>
          <Dot state={state} />
        </View>
      )}
      <View
        style={{
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 0,
          minWidth: 0,
          ...(phone
            ? { paddingVertical: under ? 8 : 0 }
            : { flexDirection: 'row', gap: 8, alignItems: 'baseline' }),
        }}
      >
        {onOpen === undefined ? (
          name
        ) : (
          <BarePress
            label={node.label}
            says
            onPress={() => onOpen(node.key)}
            more={{ ...rowMark, 'aria-current': on ? 'true' : undefined }}
            style={() =>
              phone ? reach(theme, under ? 24 : touchTarget) : [reach(theme, 24), { flexShrink: 0 }]
            }
          >
            {() => name}
          </BarePress>
        )}
        {phone ? null : detail}
        {phone ? null : word}
        {under ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 }}>
            {word}
            {detail}
          </View>
        ) : null}
      </View>
      {phone || !ends.timed ? null : (
        <View
          aria-hidden
          {...web({ dataSet: { track: '' } })}
          style={{
            width: '28%',
            height: 6,
            borderRadius: 2,
            flexShrink: 0,
            // A step whose time is not known has no bar, and keeps its place.
            backgroundColor: from === undefined || to === undefined ? 'transparent' : colors.wash,
            overflow: 'hidden',
          }}
        >
          {from === undefined || to === undefined ? null : (
            <View
              style={{
                position: 'absolute',
                start: `${100 * from}%`,
                // A step that took no time at all can still be seen.
                width: `${Math.max(1, 100 * (to - from))}%`,
                top: 0,
                bottom: 0,
                borderRadius: 2,
                // What is done was the work of an agent.
                backgroundColor: done || state === 'plain' ? colors.sea : mark,
              }}
            />
          )}
        </View>
      )}
      {ends.took === 0 ? null : (
        <View style={{ width: ends.took, flexShrink: 0 }}>
          <BareText size="tiny" face="mono" tone="faint" lines={1} align="end">
            {node.took ?? ''}
          </BareText>
        </View>
      )}
    </View>
  );
}

export interface AgentCardProps extends PressProps {
  name: string;
  short?: string;
  /** What it does now, or when it did something last. */
  line: string;
  state: 'idle' | 'live' | 'needs' | 'stopped';
  /** The state in words. */
  stateLabel: string;
  /** Under it: its cost, its share, a spark. */
  children?: ReactNode;
}

/** One agent of the map: the border is blue while it works, and magenta when it waits for a person. */
export function AgentCard({ name, short, line, state, stateLabel, children, ...press }: AgentCardProps) {
  const theme = useTheme();
  const { colors, radius } = theme;
  const opens = press.onPress !== undefined || press.href !== undefined;
  const { ref, testID } = useAnchor({ anchor: press.anchor, label: name, kind: 'part' });
  const title = (
    <BareText weight={600} lines={1}>
      {name}
    </BareText>
  );
  return (
    <View
      ref={ref}
      testID={testID}
      style={{
        gap: 8,
        padding: 12,
        minWidth: 0,
        borderWidth: state === 'live' || state === 'needs' ? 1.5 : 1,
        borderRadius: radius.control,
        borderColor: state === 'live' ? colors.sea : state === 'needs' ? colors.magenta : colors.line2,
        backgroundColor: colors.card,
      }}
    >
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <AgentBadge name={name} beside live={state === 'live'} {...(short === undefined ? {} : { short })} />
        <View style={{ flex: 1, minWidth: 0 }}>
          {opens ? (
            <BarePress {...press} anchor={undefined} label={name} says style={() => reach(theme, 24)}>
              {() => title}
            </BarePress>
          ) : (
            title
          )}
          <BareText
            size="small"
            lines={1}
            tone={
              state === 'needs'
                ? 'magenta'
                : state === 'live'
                  ? 'sea'
                  : state === 'stopped'
                    ? 'foul'
                    : 'faint'
            }
          >
            {stateLabel}
          </BareText>
        </View>
      </View>
      <Text size="small" tone="dim">
        {line}
      </Text>
      {children}
    </View>
  );
}

export interface AgentBranch {
  readonly key: string;
  readonly card: AgentCardProps;
  readonly children?: readonly AgentBranch[];
}

/** Who works for whom. */
export function AgentTree({ label, branches }: { label: string; branches: readonly AgentBranch[] }) {
  return (
    <View role="list" aria-label={label} style={{ gap: 12 }}>
      {branches.map(({ key, ...branch }) => (
        <Branch key={key} {...branch} />
      ))}
    </View>
  );
}

function Branch({ card, children = [] }: Omit<AgentBranch, 'key'>) {
  const { colors, width } = useTheme();
  // How far a branch stands in.
  const inwards = width === 'phone' ? 12 : 24;
  return (
    <View role="listitem" style={{ minWidth: 0 }}>
      <AgentCard {...card} />
      {children.length === 0 ? null : (
        <View
          role="list"
          aria-label={card.name}
          style={{
            marginStart: inwards,
            paddingTop: 12,
            gap: 12,
          }}
        >
          {children.map(({ key, ...child }, place) => (
            <View key={key} role="none" style={{ paddingStart: inwards, minWidth: 0 }}>
              <View
                aria-hidden
                style={{
                  position: 'absolute',
                  start: 0,
                  top: -12,
                  width: 1,
                  backgroundColor: colors.line2,
                  // The line ends at the last one.
                  ...(place === children.length - 1 ? { height: 37 } : { bottom: 0 }),
                }}
              />
              <View
                aria-hidden
                style={{
                  position: 'absolute',
                  start: 0,
                  top: 24,
                  width: inwards,
                  height: 1,
                  backgroundColor: colors.line2,
                }}
              />
              <Branch {...child} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
