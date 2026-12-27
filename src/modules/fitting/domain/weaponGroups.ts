import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import type { RackKind } from './model';

/**
 * 武器分组（游戏里的 Group All Weapons）：同型号的炮台 / 发射器、装同样的弹药才能同组，
 * 组内按一个装备操作。组号记在装备上，换槽位时跟着装备走；不影响任何计算结果。
 */

export type GroupedItem = FitItem & { weaponGroup?: number };

export interface SlotRef {
  kind: RackKind;
  index: number;
}

export const groupOf = (item: FitItem | undefined): number | undefined =>
  (item as GroupedItem | undefined)?.weaponGroup;

const slotIndex = (item: FitItem): number => ('index' in item.slot ? item.slot.index : -1);

/** 能同组的装备这个值相同 */
const matchKey = (item: FitItem): string =>
  `${item.type_id}:${item.charge?.type_id ?? ''}:${item.mutation ? JSON.stringify(item.mutation) : ''}`;

const withGroup = (item: FitItem, group: number | undefined): FitItem => {
  const next = { ...item } as GroupedItem;
  if (group === undefined) {
    delete next.weaponGroup;
  } else {
    next.weaponGroup = group;
  }
  return next;
};

const highs = (fit: Fit): FitItem[] =>
  fit.items.filter((item) => item.slot.type === 'high').sort((a, b) => slotIndex(a) - slotIndex(b));

/** 按给定的分组重写组号：组按第一个槽位排序从 1 编号，不足两件的不算组 */
function assign(fit: Fit, groups: FitItem[][]): Fit {
  const numbers = new Map<FitItem, number>();
  groups
    .filter((members) => members.length > 1)
    .sort((a, b) => slotIndex(a[0]!) - slotIndex(b[0]!))
    .forEach((members, i) => members.forEach((item) => numbers.set(item, i + 1)));
  let changed = false;
  const items = fit.items.map((item) => {
    const next = numbers.get(item);
    if (next === groupOf(item)) {
      return item;
    }
    changed = true;
    return withGroup(item, next);
  });
  return changed ? { ...fit, items } : fit;
}

/** 装配改动后整理：弹药或型号和组里第一件不同的退出，只剩一件的组解散 */
export function normalizeGroups(fit: Fit): Fit {
  if (!fit.items.some((item) => groupOf(item) !== undefined)) {
    return fit;
  }
  const groups = new Map<string, FitItem[]>();
  const keys = new Map<number, string>();
  for (const item of highs(fit)) {
    const group = groupOf(item);
    if (group === undefined) {
      continue;
    }
    const key = keys.get(group) ?? matchKey(item);
    keys.set(group, key);
    if (matchKey(item) === key) {
      groups.set(`${group}`, [...(groups.get(`${group}`) ?? []), item]);
    }
  }
  return assign(fit, [...groups.values()]);
}

/** 按型号和弹药把能分组的武器全部分组 */
export function groupAll(fit: Fit, weapons: ReadonlySet<number>): Fit {
  const groups = new Map<string, FitItem[]>();
  for (const item of highs(fit)) {
    if (weapons.has(item.type_id)) {
      const key = matchKey(item);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
  }
  return assign(fit, [...groups.values()]);
}

export const ungroupAll = (fit: Fit): Fit => assign(fit, []);

export const hasGroups = (fit: Fit): boolean =>
  fit.items.some((item) => groupOf(item) !== undefined);

/** 还有没分进组、但可以分的武器 */
export const canGroup = (fit: Fit, weapons: ReadonlySet<number>): boolean =>
  JSON.stringify(groupAll(fit, weapons).items.map(groupOf)) !==
  JSON.stringify(fit.items.map(groupOf));

/** 这个槽位所在组的全部槽位；不在组里就只有自己 */
export function groupSlots(fit: Fit, kind: RackKind, index: number): SlotRef[] {
  const items = kind === 'high' ? highs(fit) : [];
  const group = groupOf(items.find((item) => slotIndex(item) === index));
  return group === undefined
    ? [{ kind, index }]
    : items
        .filter((item) => groupOf(item) === group)
        .map((item) => ({ kind, index: slotIndex(item) }));
}

/** 把每个槽位扩展成它所在的组 */
export function expandSlots(fit: Fit, slots: SlotRef[]): SlotRef[] {
  const all = new Map<string, SlotRef>();
  for (const slot of slots) {
    for (const member of groupSlots(fit, slot.kind, slot.index)) {
      all.set(`${member.kind}-${member.index}`, member);
    }
  }
  return [...all.values()];
}

/** 分享链接参数（`&groups=`）：每组的高槽序号用 `.` 连接，组之间用 `~` */
export const GROUPS_PARAM = 'groups';

export function encodeGroups(fit: Fit): string | undefined {
  const groups = new Map<number, number[]>();
  for (const item of highs(fit)) {
    const group = groupOf(item);
    if (group !== undefined) {
      groups.set(group, [...(groups.get(group) ?? []), slotIndex(item)]);
    }
  }
  return groups.size > 0 ? [...groups.values()].map((list) => list.join('.')).join('~') : undefined;
}

export function applyGroups(fit: Fit, text: string): Fit {
  if (!/^\d+(\.\d+)*(~\d+(\.\d+)*)*$/.test(text) || text.length > 200) {
    return fit;
  }
  const items = highs(fit);
  const used = new Set<number>();
  const groups = text.split('~').map((part) =>
    part
      .split('.')
      .map(Number)
      .flatMap((index) => {
        const item = items.find((entry) => slotIndex(entry) === index);
        if (!item || used.has(index)) {
          return [];
        }
        used.add(index);
        return [item];
      }),
  );
  return normalizeGroups(
    assign(
      fit,
      groups.map((members) => members.filter((item) => matchKey(item) === matchKey(members[0]!))),
    ),
  );
}

export const extractGroups = (text: string): string | undefined =>
  /[?&]groups=([\d.~]+)/.exec(text)?.[1];
