import type { Fit, FitItem, State } from '@eveshipfit/dogma-engine';
import { NO_EXPORT_DETAILS, mutatedValues, type ExportDetails } from './exportDetails';
import { formatMutation } from './mutation';

/**
 * 装配数据的纯函数操作（不依赖 Vue / Pinia / axios）。
 *
 * 引擎的 `Fit` 是唯一的数据源：槽位里的装备、弹药、状态都在 `fit.items` 里，
 * 界面只读它、用这里的函数产生新的 `Fit`（不修改传入的对象）。
 */

export type RackKind = 'high' | 'medium' | 'low' | 'rig' | 'subsystem';

export const RACKS: RackKind[] = ['high', 'medium', 'low', 'rig', 'subsystem'];

/** 状态循环：离线 → 在线 → 开启 → 过载 → 离线（和游戏里点击图标的顺序一致） */
export const STATE_CYCLE: State[] = ['offline', 'online', 'active', 'overload'];

const isRack = (item: FitItem, kind: RackKind, index: number): boolean =>
  item.slot.type === kind && 'index' in item.slot && item.slot.index === index;

export function itemAt(fit: Fit, kind: RackKind, index: number): FitItem | undefined {
  return fit.items.find((item) => isRack(item, kind, index));
}

export function itemsOf(fit: Fit, kind: RackKind): FitItem[] {
  return fit.items
    .filter((item) => item.slot.type === kind)
    .sort(
      (a, b) =>
        ('index' in a.slot ? a.slot.index : 0) - ('index' in b.slot ? b.slot.index : 0),
    );
}

/** 第一个空槽位的序号；没有空位返回 -1 */
export function firstEmptyIndex(fit: Fit, kind: RackKind, count: number): number {
  for (let index = 0; index < count; index++) {
    if (!itemAt(fit, kind, index)) {
      return index;
    }
  }
  return -1;
}

const withItems = (fit: Fit, items: FitItem[]): Fit => ({ ...fit, items });

/** 把装备放进槽位（替换原有装备，保留不了弹药） */
export function setModule(
  fit: Fit,
  kind: RackKind,
  index: number,
  typeID: number,
  state: State = 'online',
): Fit {
  const rest = fit.items.filter((item) => !isRack(item, kind, index));
  const next: FitItem = {
    type_id: typeID,
    slot: { type: kind, index } as FitItem['slot'],
    state,
  };
  return withItems(fit, [...rest, next]);
}

export function clearSlot(fit: Fit, kind: RackKind, index: number): Fit {
  return withItems(
    fit,
    fit.items.filter((item) => !isRack(item, kind, index)),
  );
}

export function setState(fit: Fit, kind: RackKind, index: number, state: State): Fit {
  return withItems(
    fit,
    fit.items.map((item) => (isRack(item, kind, index) ? { ...item, state } : item)),
  );
}

/** 交换两个槽位的装备（同类型槽位；目标为空时等于移动） */
export function swapSlots(
  fit: Fit,
  aKind: RackKind,
  aIndex: number,
  bKind: RackKind,
  bIndex: number,
): Fit {
  if (aKind === bKind && aIndex === bIndex) {
    return fit;
  }
  const a = itemAt(fit, aKind, aIndex);
  const b = itemAt(fit, bKind, bIndex);
  if (!a && !b) {
    return fit;
  }
  const rest = fit.items.filter(
    (item) => !isRack(item, aKind, aIndex) && !isRack(item, bKind, bIndex),
  );
  if (b) {
    rest.push({ ...b, slot: { type: aKind, index: aIndex } as FitItem['slot'] });
  }
  if (a) {
    rest.push({ ...a, slot: { type: bKind, index: bIndex } as FitItem['slot'] });
  }
  return withItems(fit, rest);
}

export function nextState(state: State): State {
  const at = STATE_CYCLE.indexOf(state);
  return STATE_CYCLE[(at + 1) % STATE_CYCLE.length] ?? 'online';
}

/** 两个装配在数据上是否完全相同（用于跳过“没有实际变化”的历史记录） */
export function fitsEqual(a: Fit, b: Fit): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 计算用装配：去掉离线装备（只影响计算，不影响界面上的槽位显示） */
export function stripOffline(fit: Fit): Fit {
  const items = fit.items.filter((item) => item.state !== 'offline');
  return items.length === fit.items.length ? fit : { ...fit, items };
}

/** 深渊装备在 SDE 里的元组（metaGroupID） */
export const ABYSSAL_META_GROUP = 15;

const MODULE_RACKS = new Set<string>(RACKS);

/**
 * 没有随机属性值的深渊装备（SDE 里的模板数值，游戏里不会出现）。
 * 突变装备带 `mutation.attributes`；没有或为空就是模板。
 */
export function isTemplateAbyssal(item: FitItem, abyssalTypes: ReadonlySet<number>): boolean {
  if (!MODULE_RACKS.has(item.slot.type) || !abyssalTypes.has(item.type_id)) {
    return false;
  }
  const attributes = item.mutation?.attributes;
  if (!attributes) {
    return true;
  }
  return (attributes instanceof Map ? attributes.size : Object.keys(attributes).length) === 0;
}

/** 无效的深渊装备所在的槽位，键为 `${kind}-${index}` */
export function templateAbyssalSlots(fit: Fit, abyssalTypes: ReadonlySet<number>): Set<string> {
  const keys = new Set<string>();
  for (const item of fit.items) {
    if (isTemplateAbyssal(item, abyssalTypes) && 'index' in item.slot) {
      keys.add(`${item.slot.type}-${item.slot.index}`);
    }
  }
  return keys;
}

/** 计算用装配：去掉没有随机属性值的深渊装备（它们不参与任何统计） */
export function stripTemplateAbyssal(fit: Fit, abyssalTypes: ReadonlySet<number>): Fit {
  if (abyssalTypes.size === 0) {
    return fit;
  }
  const items = fit.items.filter((item) => !isTemplateAbyssal(item, abyssalTypes));
  return items.length === fit.items.length ? fit : { ...fit, items };
}

export function setCharge(
  fit: Fit,
  kind: RackKind,
  index: number,
  chargeTypeID: number | undefined,
): Fit {
  return withItems(
    fit,
    fit.items.map((item) => {
      if (!isRack(item, kind, index)) {
        return item;
      }
      const next: FitItem = { ...item };
      delete next.charge;
      return chargeTypeID ? { ...next, charge: { type_id: chargeTypeID } } : next;
    }),
  );
}

/** 换舰船：保留 implant / booster / cargo / drone，丢弃按槽位装的装备 */
export function setShip(fit: Fit, shipTypeID: number): Fit {
  const keep = new Set(['implant', 'booster', 'cargo', 'drone_bay', 'fighter_bay']);
  return {
    ...fit,
    ship: { ...fit.ship, type_id: shipTypeID },
    items: fit.items.filter((item) => keep.has(item.slot.type)),
  };
}

/**
 * 一组无人机的键：普通无人机就是 typeID；突变无人机同一类型可以有多组不同数值，
 * 所以带上基础无人机和每项突变值。放出数量按这个键记。
 */
export function droneKey(item: FitItem): string {
  const rolls = [...mutatedValues(item)].sort(([a], [b]) => a - b);
  return item.mutation && rolls.length > 0
    ? `${item.type_id}:${item.mutation.base}:${rolls.map(([id, value]) => `${id}=${value}`).join(',')}`
    : String(item.type_id);
}

export interface DroneStack {
  typeID: number;
  quantity: number;
  /** 只有突变无人机才有：droneKey 和（第一条）物品本身 */
  key?: string;
  item?: FitItem;
}

export const stackKey = (stack: { typeID: number; key?: string }): string =>
  stack.key ?? String(stack.typeID);

/** 无人机舱里的物品，同类型（突变无人机还要数值相同）合并显示 */
export function droneStacks(fit: Fit): DroneStack[] {
  const stacks = new Map<string, DroneStack>();
  for (const item of fit.items) {
    if (item.slot.type !== 'drone_bay') {
      continue;
    }
    const key = droneKey(item);
    const quantity = item.quantity ?? 1;
    const stack = stacks.get(key);
    if (stack) {
      stack.quantity += quantity;
    } else {
      stacks.set(key, {
        typeID: item.type_id,
        quantity,
        ...(key === String(item.type_id) ? {} : { key, item }),
      });
    }
  }
  return [...stacks.values()];
}

export function addDrone(fit: Fit, typeID: number): Fit {
  const existing = fit.items.find(
    (item) => item.slot.type === 'drone_bay' && droneKey(item) === String(typeID),
  );
  if (existing) {
    return withItems(
      fit,
      fit.items.map((item) =>
        item === existing ? { ...item, quantity: (item.quantity ?? 1) + 1 } : item,
      ),
    );
  }
  return withItems(fit, [
    ...fit.items,
    { type_id: typeID, slot: { type: 'drone_bay' }, quantity: 1, state: 'online' },
  ]);
}

/** `key` 见 droneKey；普通无人机可以直接传 typeID */
export function removeDrone(fit: Fit, key: number | string): Fit {
  return withItems(
    fit,
    fit.items.filter((item) => !(item.slot.type === 'drone_bay' && droneKey(item) === String(key))),
  );
}

/** 修改无人机库存数量（0 表示移除） */
export function setDroneQuantity(fit: Fit, key: number | string, quantity: number): Fit {
  const next = Math.max(0, Math.round(quantity));
  if (next <= 0) {
    return removeDrone(fit, key);
  }
  return withItems(
    fit,
    fit.items.map((item) => {
      if (item.slot.type === 'drone_bay' && droneKey(item) === String(key)) {
        return { ...item, quantity: next };
      }
      return item;
    }),
  );
}

/** 货柜里的物品，同类型合并 */
export function cargoStacks(fit: Fit): { typeID: number; quantity: number }[] {
  const stacks = new Map<number, number>();
  for (const item of fit.items) {
    if (item.slot.type === 'cargo') {
      stacks.set(item.type_id, (stacks.get(item.type_id) ?? 0) + (item.quantity ?? 1));
    }
  }
  return [...stacks].map(([typeID, quantity]) => ({ typeID, quantity }));
}

/** 把物品放进货柜（同类型合并），用于卸下脑插/增效剂 */
export function moveItemToCargo(fit: Fit, typeID: number, quantity = 1): Fit {
  const existing = fit.items.find(
    (item) => item.slot.type === 'cargo' && item.type_id === typeID,
  );
  if (existing) {
    return withItems(
      fit,
      fit.items.map((item) =>
        item === existing ? { ...item, quantity: (item.quantity ?? 1) + quantity } : item,
      ),
    );
  }
  return withItems(fit, [
    ...fit.items,
    { type_id: typeID, slot: { type: 'cargo' }, quantity, state: 'offline' },
  ]);
}

export function addCargo(fit: Fit, typeID: number, quantity = 1): Fit {
  return moveItemToCargo(fit, typeID, Math.max(1, Math.round(quantity)));
}

export function setCargoQuantity(fit: Fit, typeID: number, quantity: number): Fit {
  const next = Math.max(0, Math.round(quantity));
  if (next <= 0) {
    return withItems(
      fit,
      fit.items.filter((item) => !(item.slot.type === 'cargo' && item.type_id === typeID)),
    );
  }
  const items = fit.items.filter(
    (item) => !(item.slot.type === 'cargo' && item.type_id === typeID),
  );
  items.push({ type_id: typeID, slot: { type: 'cargo' }, quantity: next, state: 'offline' });
  return withItems(fit, items);
}

export function removeCargo(fit: Fit, typeID: number): Fit {
  return withItems(
    fit,
    fit.items.filter((item) => !(item.slot.type === 'cargo' && item.type_id === typeID)),
  );
}

/** 舰载机仓，同类型合并 */
export function fighterStacks(fit: Fit): { typeID: number; quantity: number }[] {
  const stacks = new Map<number, number>();
  for (const item of fit.items) {
    if (item.slot.type === 'fighter_bay') {
      stacks.set(item.type_id, (stacks.get(item.type_id) ?? 0) + (item.quantity ?? 1));
    }
  }
  return [...stacks].map(([typeID, quantity]) => ({ typeID, quantity }));
}

export function addFighter(fit: Fit, typeID: number, quantity = 1): Fit {
  const existing = fit.items.find(
    (item) => item.slot.type === 'fighter_bay' && item.type_id === typeID,
  );
  if (existing) {
    return withItems(
      fit,
      fit.items.map((item) =>
        item === existing ? { ...item, quantity: (item.quantity ?? 1) + quantity } : item,
      ),
    );
  }
  return withItems(fit, [
    ...fit.items,
    { type_id: typeID, slot: { type: 'fighter_bay' }, quantity, state: 'offline' },
  ]);
}

export function setFighterQuantity(fit: Fit, typeID: number, quantity: number): Fit {
  const next = Math.max(0, Math.round(quantity));
  if (next <= 0) {
    return withItems(
      fit,
      fit.items.filter((item) => !(item.slot.type === 'fighter_bay' && item.type_id === typeID)),
    );
  }
  const items = fit.items.filter(
    (item) => !(item.slot.type === 'fighter_bay' && item.type_id === typeID),
  );
  items.push({ type_id: typeID, slot: { type: 'fighter_bay' }, quantity: next, state: 'offline' });
  return withItems(fit, items);
}

export function removeFighter(fit: Fit, typeID: number): Fit {
  return withItems(
    fit,
    fit.items.filter((item) => !(item.slot.type === 'fighter_bay' && item.type_id === typeID)),
  );
}

/**
 * 导入 / 载入的装配整理成界面使用的形式：发射管里的舰载机并回舰载机仓
 * （放出数量单独返回），同类型的无人机 / 舰载机合并成一条。
 */
export function normalizeBays(fit: Fit): { fit: Fit; launched: Record<number, number> } {
  const launched: Record<number, number> = {};
  const stacks = new Map<string, FitItem>();
  const items: FitItem[] = [];
  let changed = false;
  for (const item of fit.items) {
    const tube = item.slot.type === 'fighter_tube';
    if (!tube && item.slot.type !== 'fighter_bay' && item.slot.type !== 'drone_bay') {
      items.push(item);
      continue;
    }
    const quantity = item.quantity ?? 1;
    const type = item.slot.type === 'drone_bay' ? 'drone_bay' : 'fighter_bay';
    if (tube) {
      launched[item.type_id] = (launched[item.type_id] ?? 0) + quantity;
      changed = true;
    }
    const key = `${type}:${type === 'drone_bay' ? droneKey(item) : item.type_id}`;
    const stack = stacks.get(key);
    if (stack) {
      stack.quantity = (stack.quantity ?? 1) + quantity;
      changed = true;
      continue;
    }
    const next: FitItem = tube
      ? { ...item, slot: { type: 'fighter_bay' }, quantity, state: 'offline' }
      : { ...item };
    stacks.set(key, next);
    items.push(next);
  }
  return { fit: changed ? { ...fit, items } : fit, launched };
}

/** 脑插槽（引擎 index 1–10），每槽只有一个 */
export function implantItems(fit: Fit): FitItem[] {
  return fit.items
    .filter((item) => item.slot.type === 'implant')
    .sort((a, b) => ('index' in a.slot ? a.slot.index : 0) - ('index' in b.slot ? b.slot.index : 0));
}

export function setImplant(fit: Fit, index: number, typeID: number): Fit {
  let next = fit;
  const existing = fit.items.find(
    (item) => item.slot.type === 'implant' && 'index' in item.slot && item.slot.index === index,
  );
  if (existing && existing.type_id !== typeID) {
    next = moveItemToCargo(next, existing.type_id, 1);
  }
  const items = next.items.filter(
    (item) => !(item.slot.type === 'implant' && 'index' in item.slot && item.slot.index === index),
  );
  items.push({ type_id: typeID, slot: { type: 'implant', index }, state: 'online' });
  return withItems(next, items);
}

export function clearImplantToCargo(fit: Fit, index: number): Fit {
  const item = fit.items.find(
    (entry) => entry.slot.type === 'implant' && 'index' in entry.slot && entry.slot.index === index,
  );
  if (!item) {
    return fit;
  }
  const removed = withItems(
    fit,
    fit.items.filter(
      (entry) => !(entry.slot.type === 'implant' && 'index' in entry.slot && entry.slot.index === index),
    ),
  );
  return moveItemToCargo(removed, item.type_id, 1);
}

/** 增效剂槽（引擎 index 1–3），每槽只有一个；默认生效（active） */
export function boosterItems(fit: Fit): FitItem[] {
  return fit.items
    .filter((item) => item.slot.type === 'booster')
    .sort((a, b) => ('index' in a.slot ? a.slot.index : 0) - ('index' in b.slot ? b.slot.index : 0));
}

export function setBooster(fit: Fit, index: number, typeID: number): Fit {
  const slotIndex = Math.max(1, Math.round(index));
  let next = fit;
  const existing = fit.items.find(
    (item) =>
      item.slot.type === 'booster' && 'index' in item.slot && item.slot.index === slotIndex,
  );
  if (existing && existing.type_id !== typeID) {
    next = moveItemToCargo(next, existing.type_id, 1);
  }
  const items = next.items.filter(
    (item) =>
      !(item.slot.type === 'booster' && 'index' in item.slot && item.slot.index === slotIndex),
  );
  items.push({ type_id: typeID, slot: { type: 'booster', index: slotIndex }, state: 'active' });
  return withItems(next, items);
}

export function clearBoosterToCargo(fit: Fit, index: number): Fit {
  const item = fit.items.find(
    (entry) => entry.slot.type === 'booster' && 'index' in entry.slot && entry.slot.index === index,
  );
  if (!item) {
    return fit;
  }
  const removed = withItems(
    fit,
    fit.items.filter(
      (entry) => !(entry.slot.type === 'booster' && 'index' in entry.slot && entry.slot.index === index),
    ),
  );
  return moveItemToCargo(removed, item.type_id, 1);
}

/** 校验：弹药能否装进某个装备（chargeGroup1..5 = 604/605/606/609/610，chargeSize = 128） */
export function chargeFits(
  module: { attributes: Map<number, number> },
  charge: { groupID: number; size?: number },
): boolean {
  const groups = [604, 605, 606, 609, 610]
    .map((id) => module.attributes.get(id))
    .filter((value): value is number => value !== undefined);
  if (!groups.includes(charge.groupID)) {
    return false;
  }
  const size = module.attributes.get(128);
  return size === undefined || charge.size === undefined || size === charge.size;
}

const EFT_RACKS: { kind: RackKind; empty: string }[] = [
  { kind: 'low', empty: 'Low' },
  { kind: 'medium', empty: 'Med' },
  { kind: 'high', empty: 'High' },
  { kind: 'rig', empty: 'Rig' },
  { kind: 'subsystem', empty: 'Subsystem' },
];

/**
 * 导出 EFT 文本。顺序：低 / 中 / 高 / 改装件 / 子系统，然后无人机、植入体与增效剂、货舱。
 * 槽位中间的空位写成 `[Empty Low slot]`，重新导入时槽位序号才不会错位。
 * `nameOf` 必须返回**英文**名（EFT 只认英文）。
 *
 * 突变装备按 PyFa 的写法：装备行写原版装备名加 ` [n]`，文末每件一段
 * `[n] 原版装备` / 突变质体 / `属性 值, ...`。查不到突变信息时写深渊装备本身的名字。
 */
export function toEft(
  fit: Fit,
  fitName: string,
  nameOf: (typeID: number) => string,
  details: ExportDetails = NO_EXPORT_DETAILS,
): string {
  const lines: string[] = [`[${nameOf(fit.ship.type_id)}, ${fitName}]`];
  const mutations: string[] = [];

  for (const { kind, empty } of EFT_RACKS) {
    const items = itemsOf(fit, kind);
    if (items.length === 0) {
      continue;
    }
    const last = Math.max(...items.map((item) => ('index' in item.slot ? item.slot.index : 0)));
    const block: string[] = [];
    for (let index = 0; index <= last; index++) {
      const item = itemAt(fit, kind, index);
      if (!item) {
        block.push(`[Empty ${empty} slot]`);
        continue;
      }
      const charge = item.charge ? `, ${nameOf(item.charge.type_id)}` : '';
      const offline = item.state === 'offline' ? ' /OFFLINE' : '';
      const mutation = details.mutation(item);
      if (mutation) {
        const reference = mutations.length + 1;
        block.push(`${nameOf(mutation.base)}${charge}${offline} [${reference}]`);
        mutations.push(formatMutation(mutation, nameOf, `[${reference}] `));
        continue;
      }
      block.push(`${nameOf(item.type_id)}${charge}${offline}`);
    }
    lines.push('', ...block);
  }

  const drones = droneStacks(fit);
  if (drones.length > 0) {
    lines.push('');
    for (const drone of drones) {
      const mutation = drone.item && details.mutation(drone.item);
      if (mutation) {
        const reference = mutations.length + 1;
        lines.push(`${nameOf(mutation.base)} x${drone.quantity} [${reference}]`);
        mutations.push(formatMutation(mutation, nameOf, `[${reference}] `));
      } else {
        lines.push(`${nameOf(drone.typeID)} x${drone.quantity}`);
      }
    }
  }

  const fighters = fighterStacks(fit);
  if (fighters.length > 0) {
    lines.push('', ...fighters.map((fighter) => `${nameOf(fighter.typeID)} x${fighter.quantity}`));
  }

  const implants = fit.items
    .filter((item) => item.slot.type === 'implant' || item.slot.type === 'booster')
    .map((item) => nameOf(item.type_id));
  if (implants.length > 0) {
    lines.push('', ...implants);
  }

  const cargo = fit.items
    .filter((item) => item.slot.type === 'cargo')
    .map((item) => `${nameOf(item.type_id)} x${item.quantity ?? 1}`);
  if (cargo.length > 0) {
    lines.push('', ...cargo);
  }

  if (mutations.length > 0) {
    lines.push('', mutations.join('\n\n'));
  }

  return `${lines.join('\n')}\n`;
}

/**
 * 界面上显示的状态：引擎里的状态是“请求的状态”，被动装备（没有默认效果）只能在线，
 * 不能开启；没有过载属性的装备不能过载。这样被动装备不会显示成绿色。
 */
export function displayState(
  state: State,
  typeID: number,
  caps: { activatable: Set<number>; heatable: Set<number> },
): State {
  if ((state === 'active' || state === 'overload') && !caps.activatable.has(typeID)) {
    return 'online';
  }
  if (state === 'overload' && !caps.heatable.has(typeID)) {
    return 'active';
  }
  return state;
}

export function withDisplayStates(
  fit: Fit,
  caps: { activatable: Set<number>; heatable: Set<number> } | undefined,
): Fit {
  if (!caps) {
    return fit;
  }
  const racks = new Set(['high', 'medium', 'low']);
  return {
    ...fit,
    items: fit.items.map((item) =>
      racks.has(item.slot.type)
        ? { ...item, state: displayState(item.state, item.type_id, caps) }
        : item,
    ),
  };
}
