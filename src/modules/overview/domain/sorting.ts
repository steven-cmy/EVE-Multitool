import { angularVelocity, type Mark } from './preview';
import { isHostile, type SampleObject } from './samples';

export interface Sorting {
  column: string;
  ascending: boolean;
}
export const DEFAULT_SORTING: Sorting = { column: 'DISTANCE', ascending: true };

export interface SortableRow {
  object: SampleObject;
  name: string;
  type: string;
  flag?: Mark;
  background?: Mark;
}

/** 点列标题：同一列反向；换一列时方向不变，和游戏一样 */
export const nextSorting = (current: Sorting, column: string): Sorting =>
  current.column === column
    ? { column, ascending: !current.ascending }
    : { column, ascending: current.ascending };

type Key = string | number;

/** 一行在某一列上的排序依据。数值列按实际数值；不会动的对象显示“-”，按 0 排；文字不分大小写 */
function keysOf({ object, name, type, flag, background }: SortableRow, column: string): Key[] {
  switch (column) {
    case 'ICON':
      return [
        flag?.state ?? 0,
        Number(isHostile(object)),
        background?.state ?? 0,
        object.groupID,
        object.typeID,
      ];
    case 'DISTANCE':
      return [object.distance];
    case 'SIZE':
      return [object.size];
    case 'VELOCITY':
      return [object.velocity ?? 0];
    case 'RADIALVELOCITY':
      return [object.radial ?? 0];
    case 'TRANSVERSALVELOCITY':
      return [object.transversal ?? 0];
    case 'ANGULARVELOCITY':
      return [angularVelocity(object) ?? 0];
    case 'NAME':
      return [name.toLowerCase()];
    case 'TYPE':
      return [type.toLowerCase()];
    case 'TAG':
      return [(object.tag ?? '').toLowerCase()];
    case 'CORPORATION':
      return [(object.corporation ?? '').toLowerCase()];
    case 'ALLIANCE':
      return [(object.alliance ?? '').toLowerCase()];
    default:
      return [];
  }
}

function compareKeys(a: readonly Key[], b: readonly Key[]): number {
  for (const [index, left] of a.entries()) {
    const right = b[index]!;
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
}

/**
 * 和游戏一样：先比点选的那一列，相同时依次比它右边的列，方向一致；都相同的按距离从近到远。
 * 点选的列在当前标签页里没有显示时，只按距离排。
 */
export function compareRows({ column, ascending }: Sorting, columns: readonly string[]) {
  const from = columns.indexOf(column);
  const used = from < 0 ? [] : columns.slice(from);
  return (a: SortableRow, b: SortableRow): number => {
    for (const item of used) {
      const order = compareKeys(keysOf(a, item), keysOf(b, item));
      if (order) return ascending ? order : -order;
    }
    return a.object.distance - b.object.distance;
  };
}
