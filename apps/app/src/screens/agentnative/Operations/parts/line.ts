import type { DataOf } from '@superseo/screens/define';

export type LineList = DataOf<'main', 'mcp.operation_list'>;
export type Line = LineList['items'][number];
export type Group = LineList['groups'][number];

export const effects = ['READ', 'WRITE', 'DANGER'] as const satisfies readonly Line['effect'][];
export const releases = [
  'none',
  'confirm',
  'person',
  'by_state',
] as const satisfies readonly Line['release'][];

export const releaseWords = {
  none: 'operations.release.none',
  confirm: 'operations.release.confirm',
  person: 'operations.release.person',
  by_state: 'operations.release.by_state',
} as const satisfies Record<Line['release'], string>;

/**
 * The areas of the menu, over the groups of the registry. A group that no area names stands under "Others".
 * In the address an area stands where a group does, so no group may have the key of one.
 */
export const areas = [
  {
    key: 'organization',
    name: 'operations.area.organization',
    groups: ['org', 'member', 'billing', 'settings'],
  },
  { key: 'products', name: 'operations.area.products', groups: ['product', 'source', 'fact', 'audience'] },
  { key: 'plans', name: 'operations.area.plans', groups: ['plan', 'campaign', 'task', 'queue', 'weekly'] },
  {
    key: 'releases',
    name: 'operations.area.releases',
    groups: ['draft', 'approval', 'placement', 'link', 'standing', 'decision'],
  },
  { key: 'venues', name: 'operations.area.venues', groups: ['venue', 'account', 'store', 'asset'] },
  { key: 'leads', name: 'operations.area.leads', groups: ['lead', 'thread', 'outreach', 'suppression'] },
  { key: 'numbers', name: 'operations.area.numbers', groups: ['metric', 'sample', 'insight', 'revision'] },
  { key: 'connections', name: 'operations.area.connections', groups: ['connection', 'browser', 'runner'] },
  {
    key: 'agents',
    name: 'operations.area.agents',
    groups: ['agent', 'run', 'instruction', 'knowledge', 'lesson', 'budget'],
  },
  { key: 'chats', name: 'operations.area.chats', groups: ['chat'] },
  { key: 'notices', name: 'operations.area.notices', groups: ['notification', 'event', 'file'] },
  { key: 'access', name: 'operations.area.access', groups: ['mcp', 'gui'] },
] as const;

export interface Area {
  readonly key: (typeof areas)[number]['key'] | 'others';
  readonly name: (typeof areas)[number]['name'] | 'operations.area.others';
  readonly groups: readonly Group[];
}

export function areasOf(groups: readonly Group[]): readonly Area[] {
  const named = areas.map((area) => ({
    key: area.key,
    name: area.name,
    groups: area.groups.flatMap((name) => groups.filter((group) => group.name === name)),
  }));
  const known = new Set(named.flatMap((area) => area.groups));
  const others = groups.filter((group) => !known.has(group));
  return [
    ...named,
    { key: 'others' as const, name: 'operations.area.others' as const, groups: others },
  ].filter((area) => area.groups.length > 0);
}

/** Whether the address names an area and not a group. */
export const isArea = (text: string | null): text is Area['key'] =>
  text === 'others' || areas.some(({ key }) => key === text);

export const linesOf = ({ groups }: Area): number => groups.reduce((sum, { count }) => sum + count, 0);

export const countOf = (lines: readonly Line[], is: (line: Line) => boolean): number =>
  lines.filter(is).length;

/** As a table for a spreadsheet. A field in quotes may hold a comma, and a quote in it is written twice. */
export function csvOf(lines: readonly Line[]): string {
  const fields = [
    'name',
    'group',
    'sentence',
    'effect',
    'release',
    'agents',
    'role',
    'level',
    'screen',
  ] as const satisfies readonly (keyof Line)[];
  const row = (values: readonly string[]) =>
    values.map((value) => `"${value.replaceAll('"', '""')}"`).join(',');
  return [row(fields), ...lines.map((line) => row(fields.map((field) => String(line[field] ?? ''))))].join(
    '\r\n',
  );
}
