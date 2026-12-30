import type { DataTableColumns } from 'naive-ui';
import type { Counts } from '../domain/data';

const COLUMNS = ['rooms', 'sentries', 'boxes', 'spawns'] as const;

/** 几间、几座炮台等，同名的版本靠它们分得出来；没有房间数据时写横线 */
export const countColumns = <T extends { counts: Counts }>(
  t: (key: string) => string,
): DataTableColumns<T> =>
  COLUMNS.map((key) => ({
    key,
    title: t(`dungeon.column.${key}`),
    width: 105,
    align: 'right',
    render: ({ counts }) => (counts.rooms ? counts[key] : '—'),
  }));
