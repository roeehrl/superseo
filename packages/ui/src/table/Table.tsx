import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { movingKeys, rowMark } from '#platform/keys.ts';
import { useAnchor, useReadable } from '../anchor/context.tsx';
import { plainText } from '../anchor/plain.ts';
import { Skeleton } from '../blocks/Skeleton.tsx';
import { IconButton } from '../button/Button.tsx';
import { Field } from '../field/Field.tsx';
import { Select } from '../field/Input.tsx';
import { Icon } from '../icons/Icon.tsx';
import { ScrollX } from '../layout/Flex.tsx';
import { BarePress } from '../press/Press.tsx';
import { reach } from '../press/reach.ts';
import { Hidden } from '../text/Hidden.tsx';
import { BareText, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { web } from '../web.ts';

export interface Column<Row> {
  readonly key: string;
  readonly head: string;
  /** Its share of the width. 1 without it. */
  readonly share?: number;
  /** Figures: in the mono face, at the end of the cell. */
  readonly numeric?: boolean;
  /** What stands in the cell. A string is set as text, and anything else as it is. */
  readonly cell: (row: Row) => ReactNode;
  /** The cell in words, for whoever reads the page as data. Needed where the cell is drawn by a component. */
  readonly text?: (row: Row) => string;
  readonly sorts?: boolean;
  /** Said by a screen reader and not drawn: over a column of buttons. */
  readonly quiet?: boolean;
}

export interface Sorting {
  readonly key: string;
  readonly direction: 'ascending' | 'descending';
}

export interface Sort {
  /** What it is sorted by now. */
  readonly by?: Sorting | undefined;
  readonly onChange: (sorting: Sorting) => void;
  readonly words: {
    /** Over the columns to choose from: "Sort by". */
    readonly by: string;
    /** What turns the order round, and what it then is: "Smallest first", "Largest first". */
    readonly ascending: string;
    readonly descending: string;
    /** The word that closes the list of a phone. */
    readonly close: string;
  };
}

export interface TableProps<Row> {
  /** What it is a table of. */
  label: string;
  /** The first names the row. On a phone it is the title of its card. */
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  keyOf: (row: Row) => string;
  /** The test id of a row: `task-<id>` (18a section 6). */
  anchorOf?: (row: Row) => string;
  /** Where a row leads. Its first cell is then the link. */
  hrefOf?: (row: Row) => string | undefined;
  onOpen?: (row: Row) => void;
  /** The key of the row that is open. */
  selected?: string | undefined;
  /** Of the columns that sort. Their heads change it, and on a phone a field over the cards. */
  sort?: Sort | undefined;
  /** Under the rows, by the key of the column. */
  totals?: Readonly<Record<string, string>>;
  dense?: boolean;
  /** Under this many points it scrolls sideways inside its card. */
  minWidth?: number;
  /** Rows of its own shape stand there until the first answer. */
  loading?: boolean;
  /** In place of the rows when there are none. */
  empty?: ReactNode;
}

const words = <Row,>(column: Column<Row>, row: Row): string => {
  if (column.text) return column.text(row);
  return plainText(column.cell(row));
};

function Cell({ children, numeric }: { children: ReactNode; numeric: boolean | undefined }) {
  if (typeof children !== 'string' && typeof children !== 'number') return children;
  return numeric ? (
    <BareText size="control" face="mono" align="end">
      {children}
    </BareText>
  ) : (
    <BareText size="body">{children}</BareText>
  );
}

/** Records in rows. Under 720 points each is a card, with the same content (18a section 5). */
export function Table<Row>(props: TableProps<Row>) {
  const { width } = useTheme();
  const { label, columns, rows, keyOf, anchorOf, loading = false } = props;
  useReadable(() => ({
    kind: 'table',
    table: {
      label,
      columns: columns.map((column) => column.head),
      rows: rows.map((row) => ({
        testId: anchorOf?.(row) ?? null,
        cells: columns.map((column) => words(column, row)),
      })),
    },
  }));
  if (!loading && rows.length === 0 && props.empty !== undefined) return props.empty;
  if (width === 'phone') return <Cards {...props} />;
  const table = (
    <View
      role="table"
      aria-label={label}
      aria-busy={loading}
      {...movingKeys('row')}
      style={{ flexGrow: 1, minWidth: 0 }}
    >
      <View role="rowgroup">
        <Heads {...props} />
      </View>
      <View role="rowgroup">
        {loading && rows.length === 0
          ? [0, 1, 2].map((place) => (
              <Waiting key={place} columns={columns} dense={props.dense} last={place === 2} />
            ))
          : rows.map((row, place) => (
              <TableRow
                key={keyOf(row)}
                {...props}
                row={row}
                last={place === rows.length - 1 && props.totals === undefined}
              />
            ))}
      </View>
      {props.totals === undefined ? null : (
        <View role="rowgroup">
          <Totals {...props} totals={props.totals} />
        </View>
      )}
    </View>
  );
  return props.minWidth === undefined ? (
    table
  ) : (
    <ScrollX label={label} minWidth={props.minWidth}>
      {table}
    </ScrollX>
  );
}

const share = <Row,>(column: Column<Row>): ViewStyle => ({
  flexGrow: column.share ?? 1,
  flexShrink: 1,
  flexBasis: 0,
  minWidth: 0,
  paddingHorizontal: 12,
  justifyContent: 'center',
  ...(column.numeric ? { alignItems: 'flex-end' } : {}),
});

function Heads<Row>({ columns, sort }: TableProps<Row>) {
  const { colors } = useTheme();
  return (
    <View
      role="row"
      style={{
        flexDirection: 'row',
        backgroundColor: colors.chart,
        borderBottomWidth: 1,
        borderColor: colors.line,
        paddingHorizontal: 4,
      }}
    >
      {columns.map((column) => (
        <Head key={column.key} column={column} sort={sort} />
      ))}
    </View>
  );
}

function Head<Row>({ column, sort }: { column: Column<Row>; sort: Sort | undefined }) {
  const { ref } = useAnchor({ label: column.head, kind: 'column' });
  const sorted = sort?.by?.key === column.key ? sort.by.direction : undefined;
  const name = (
    <BareText
      size="label"
      face="mono"
      weight={500}
      tone={sorted ? 'ink' : 'faint'}
      lines={2}
      style={{ letterSpacing: 0.8 }}
      more={{ dataSet: { tableHead: '' } }}
    >
      {column.head}
    </BareText>
  );
  return (
    <View
      ref={ref}
      role="columnheader"
      {...web({ 'aria-sort': column.sorts ? (sorted ?? 'none') : undefined })}
      style={[share(column), { paddingVertical: 8 }]}
    >
      {column.quiet ? (
        <Hidden>{column.head}</Hidden>
      ) : column.sorts && sort ? (
        <BarePress
          label={column.head}
          says
          onPress={() =>
            sort.onChange({
              key: column.key,
              direction: sorted === 'descending' ? 'ascending' : 'descending',
            })
          }
          style={() => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            minHeight: 24,
            marginVertical: -4,
          })}
        >
          {() => (
            <>
              {name}
              {sorted ? (
                <Icon name={sorted === 'ascending' ? 'arrowup' : 'arrowdown'} size={12} tone="ink" />
              ) : null}
            </>
          )}
        </BarePress>
      ) : (
        name
      )}
    </View>
  );
}

function Opening<Row>({
  row,
  hrefOf,
  onOpen,
  column,
  selected,
}: TableProps<Row> & { row: Row; column: Column<Row> }) {
  const theme = useTheme();
  const href = hrefOf?.(row);
  const content = column.cell(row);
  if (href === undefined && onOpen === undefined) return <Cell numeric={column.numeric}>{content}</Cell>;
  return (
    <BarePress
      label={words(column, row)}
      says
      href={href}
      onPress={onOpen ? () => onOpen(row) : undefined}
      more={{ ...rowMark, 'aria-current': selected === undefined ? undefined : 'true' }}
      style={() => reach(theme, 24)}
    >
      {() => (typeof content === 'string' ? <BareText weight={600}>{content}</BareText> : content)}
    </BarePress>
  );
}

function TableRow<Row>(props: TableProps<Row> & { row: Row; last: boolean }) {
  const { row, columns, anchorOf, keyOf, selected, dense = false, last } = props;
  const { colors } = useTheme();
  const on = selected !== undefined && selected === keyOf(row);
  const [first] = columns;
  const { ref, testID } = useAnchor({
    anchor: anchorOf?.(row),
    label: first ? words(first, row) : '',
    kind: 'part',
  });
  return (
    <View
      ref={ref}
      testID={testID}
      role="row"
      style={{
        flexDirection: 'row',
        paddingHorizontal: 4,
        paddingVertical: dense ? 4 : 8,
        minHeight: dense ? 34 : 42,
        borderBottomWidth: last ? 0 : 1,
        borderColor: colors.line,
        backgroundColor: on ? colors.wash : 'transparent',
      }}
    >
      {columns.map((column, place) => (
        <View key={column.key} role={place === 0 ? 'rowheader' : 'cell'} style={share(column)}>
          {place === 0 ? (
            <Opening {...props} selected={on ? selected : undefined} column={column} />
          ) : (
            <Cell numeric={column.numeric}>{column.cell(row)}</Cell>
          )}
        </View>
      ))}
    </View>
  );
}

function Totals<Row>({ columns, totals }: TableProps<Row> & { totals: Readonly<Record<string, string>> }) {
  const { colors } = useTheme();
  return (
    <View
      role="row"
      style={{
        flexDirection: 'row',
        paddingHorizontal: 4,
        paddingVertical: 12,
        borderTopWidth: 1,
        borderColor: colors.line2,
      }}
    >
      {columns.map((column, place) => (
        <View
          key={column.key}
          role={place === 0 && totals[column.key] ? 'rowheader' : 'cell'}
          style={share(column)}
        >
          <BareText size="control" weight={600} face={column.numeric ? 'mono' : 'text'}>
            {totals[column.key] ?? ''}
          </BareText>
        </View>
      ))}
    </View>
  );
}

function Waiting<Row>({
  columns,
  dense,
  last,
}: {
  columns: readonly Column<Row>[];
  dense: boolean | undefined;
  last: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      role="row"
      style={{
        flexDirection: 'row',
        paddingHorizontal: 4,
        minHeight: dense ? 34 : 42,
        borderBottomWidth: last ? 0 : 1,
        borderColor: colors.line,
      }}
    >
      {columns.map((column) => (
        <View key={column.key} role="cell" style={share(column)}>
          <Skeleton width={column.numeric ? 40 : '70%'} />
        </View>
      ))}
    </View>
  );
}

function Cards<Row>(props: TableProps<Row>) {
  const { label, columns, rows, keyOf, loading = false, totals } = props;
  const { colors } = useTheme();
  if (loading && rows.length === 0) {
    return (
      <View role="list" aria-label={label} aria-busy>
        {[0, 1, 2].map((place) => (
          <View
            key={place}
            role="listitem"
            style={{ padding: 16, gap: 12, borderBottomWidth: place === 2 ? 0 : 1, borderColor: colors.line }}
          >
            <Skeleton width="60%" />
            <Skeleton width="85%" />
          </View>
        ))}
      </View>
    );
  }
  const cards = (
    <View role="list" aria-label={label}>
      {rows.map((row, place) => (
        <RowCard
          key={keyOf(row)}
          {...props}
          row={row}
          last={place === rows.length - 1 && totals === undefined}
        />
      ))}
      {totals === undefined ? null : (
        <View role="listitem" style={{ padding: 16, gap: 8 }}>
          {columns.map((column) =>
            totals[column.key] === undefined ? null : (
              <Pair key={column.key} head={column.head} value={totals[column.key]} numeric={column.numeric} />
            ),
          )}
        </View>
      )}
    </View>
  );
  const sorts = columns.filter((column) => column.sorts);
  if (props.sort === undefined || sorts.length === 0) return cards;
  return (
    <View>
      <SortBy sort={props.sort} columns={sorts} />
      {cards}
    </View>
  );
}

/** Cards have no heads to press, so the order has a field of its own. */
function SortBy<Row>({ sort, columns }: { sort: Sort; columns: readonly Column<Row>[] }) {
  const { colors } = useTheme();
  const { by, onChange, words } = sort;
  const now = columns.find((column) => column.key === by?.key);
  const direction = by?.direction ?? 'descending';
  const other = direction === 'descending' ? 'ascending' : 'descending';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 8,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.chart,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Field label={words.by} {...(now === undefined ? {} : { note: words[direction] })}>
          <Select
            options={columns.map(({ key, head }) => ({ value: key, label: head }))}
            value={now?.key ?? null}
            onChange={(key) => onChange({ key, direction })}
            closeLabel={words.close}
          />
        </Field>
      </View>
      {/* A button places itself at the start of a row, and this one is level with its field. */}
      <View>
        <IconButton
          icon={direction === 'ascending' ? 'arrowup' : 'arrowdown'}
          label={words[other]}
          disabled={now === undefined}
          onPress={() => {
            if (now !== undefined) onChange({ key: now.key, direction: other });
          }}
        />
      </View>
    </View>
  );
}

function RowCard<Row>(props: TableProps<Row> & { row: Row; last: boolean }) {
  const { row, columns, anchorOf, keyOf, selected, last } = props;
  const { colors } = useTheme();
  const on = selected !== undefined && selected === keyOf(row);
  const [first, ...rest] = columns;
  const { ref, testID } = useAnchor({
    anchor: anchorOf?.(row),
    label: first ? words(first, row) : '',
    kind: 'part',
  });
  return (
    <View
      ref={ref}
      testID={testID}
      role="listitem"
      style={{
        padding: 16,
        gap: 4,
        borderBottomWidth: last ? 0 : 1,
        borderColor: colors.line,
        backgroundColor: on ? colors.wash : 'transparent',
      }}
    >
      {first ? (
        <View style={{ minHeight: 24, justifyContent: 'center' }}>
          <Opening {...props} selected={on ? selected : undefined} column={first} />
        </View>
      ) : null}
      {rest.map((column) =>
        column.quiet ? (
          <View key={column.key}>{column.cell(row)}</View>
        ) : (
          <Pair key={column.key} head={column.head} value={column.cell(row)} numeric={column.numeric} />
        ),
      )}
    </View>
  );
}

function Pair({ head, value, numeric }: { head: string; value: ReactNode; numeric: boolean | undefined }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 24 }}>
      <View style={{ width: 116, flexShrink: 0 }}>
        <Text size="small" tone="faint">
          {head}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
        <Cell numeric={numeric}>{value}</Cell>
      </View>
    </View>
  );
}
