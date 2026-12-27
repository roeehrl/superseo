/** The values of a drawing as a table. Every chart has one, so nothing is in the drawing alone. */
import { Platform, View } from 'react-native';
import { useReadable } from '../anchor/index.ts';
import { BareText } from '../text/Text.tsx';
import { useTheme } from '../theme/index.ts';
import { ForReaders } from './Drawing.tsx';

export interface DataColumn {
  readonly head: string;
  /** Figures, in the mono face at the end. A column of words is in the text face at the start. */
  readonly numeric?: boolean;
}

export interface DataTableProps {
  /** What the table holds, in the words of the drawing. */
  caption: string;
  columns: readonly DataColumn[];
  /** The first cell of a row names it. */
  rows: readonly { id: string; cells: readonly string[] }[];
  /** Whether the eye sees it too, in the place of the drawing. */
  shown?: boolean;
  /** Some of its words were written outside the platform, such as search queries. */
  outside?: boolean;
}

export function DataTable({ caption, columns, rows, shown = false, outside = false }: DataTableProps) {
  const { colors } = useTheme();
  const heads = columns.map(({ head }) => head);
  useReadable(() =>
    outside
      ? {
          kind: 'outside',
          testId: null,
          caption,
          text: [heads, ...rows.map(({ cells }) => cells)].map((cells) => cells.join(' | ')).join('\n'),
        }
      : {
          kind: 'table',
          table: { label: caption, columns: heads, rows: rows.map(({ cells }) => ({ testId: null, cells })) },
        },
  );
  const cell = { flex: 1, minWidth: 72, paddingVertical: 8, paddingHorizontal: 12 } as const;
  const line = { flexDirection: 'row', borderBottomWidth: 1, borderColor: colors.line } as const;
  const table = (
    <View role="table" aria-label={caption}>
      <View role="rowgroup">
        <View role="row" style={{ ...line, backgroundColor: colors.chart }}>
          {columns.map(({ head, numeric }) => (
            <View key={head} role="columnheader" style={cell}>
              <BareText size="tiny" face="mono" weight={500} tone="faint" align={numeric ? 'end' : 'start'}>
                {head}
              </BareText>
            </View>
          ))}
        </View>
      </View>
      <View role="rowgroup">
        {rows.map(({ id, cells }) => (
          <View
            key={id}
            role="row"
            style={line}
            // A phone's reader knows no cells, so a row is read as one sentence there.
            {...(Platform.OS === 'web'
              ? {}
              : {
                  accessible: true,
                  'aria-label': cells
                    .map((text, index) => (index === 0 ? text : `${heads[index] ?? ''} ${text}`))
                    .join(', '),
                })}
          >
            {cells.map((text, index) => (
              <View key={heads[index]} role={index === 0 ? 'rowheader' : 'cell'} style={cell}>
                <BareText
                  size="control"
                  // "Not in yet" among figures is words all the same.
                  face={columns[index]?.numeric && /\d/.test(text) ? 'mono' : 'text'}
                  align={columns[index]?.numeric ? 'end' : 'start'}
                >
                  {text}
                </BareText>
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
  return shown ? table : <ForReaders>{table}</ForReaders>;
}
