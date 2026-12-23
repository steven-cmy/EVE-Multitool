import type { SampleObject } from './samples';

/**
 * 预览里自己船上的装备：真实类型和循环时间（毫秒）；targeted 的要有目标才能启动。
 * opening 是一开始就在运行的：打第几个目标，或者对自己用
 */
export interface ShipModule {
  typeID: number;
  cycle: number;
  targeted: boolean;
  opening?: 0 | 1 | 'self';
}

export const COMBAT_MODULES: readonly ShipModule[] = [
  { typeID: 2889, cycle: 3750, targeted: true, opening: 0 }, // 200mm 自动加农炮 II
  { typeID: 13003, cycle: 6000, targeted: true, opening: 1 }, // 小型能量中和器 II
  { typeID: 448, cycle: 5000, targeted: true, opening: 0 }, // 跃迁扰频器 II
  { typeID: 527, cycle: 5000, targeted: true }, // 停滞缠绕光束 II
  { typeID: 440, cycle: 10_000, targeted: false, opening: 'self' }, // 5MN 微型跃迁推进器 II
  { typeID: 1183, cycle: 6000, targeted: false }, // 小型装甲维修器 II
];

const BARGE_MODULES: readonly ShipModule[] = [
  { typeID: 2281, cycle: 10_000, targeted: false, opening: 'self' }, // 多谱式护盾增强器 II
  { typeID: 10850, cycle: 3000, targeted: false }, // 中型护盾回充增量器 II
  { typeID: 12058, cycle: 10_000, targeted: false }, // 10MN 加力燃烧器 II
];
export const MINING_MODULES: readonly ShipModule[] = [
  { typeID: 17912, cycle: 45_000, targeted: true, opening: 0 }, // 调制型露天采矿器 II
  { typeID: 17912, cycle: 45_000, targeted: true, opening: 1 },
  ...BARGE_MODULES,
];
export const ICE_MODULES: readonly ShipModule[] = [
  { typeID: 22229, cycle: 200_000, targeted: true, opening: 0 }, // 冰矿采集器 II
  { typeID: 22229, cycle: 200_000, targeted: true, opening: 0 },
  ...BARGE_MODULES,
];
/** 赶路和运货：不打人，只有推进和抗性 */
export const TRAVEL_MODULES: readonly ShipModule[] = [
  { typeID: 12076, cycle: 10_000, targeted: false, opening: 'self' }, // 50MN 微型跃迁推进器 II
  { typeID: 2281, cycle: 10_000, targeted: false, opening: 'self' }, // 多谱式护盾增强器 II
  { typeID: 33915, cycle: 12_000, targeted: false }, // 中型微型跳跃引擎
  { typeID: 10850, cycle: 3000, targeted: false }, // 中型护盾回充增量器 II
];

/**
 * 装备按钮的状态，和游戏一致：
 * waiting 点了但没有目标，等玩家选一个；stopping 已经点停，要跑完这一轮才停下，期间点不动。
 */
export type ModuleState =
  | { status: 'idle' | 'waiting' }
  | { status: 'active' | 'stopping'; since: number; target?: string };

const IDLE: ModuleState = { status: 'idle' };

export const isRunning = (
  state: ModuleState,
): state is Extract<ModuleState, { status: 'active' | 'stopping' }> =>
  state.status === 'active' || state.status === 'stopping';

export function start(module: ShipModule, target: string | undefined, now: number): ModuleState {
  if (!module.targeted) return { status: 'active', since: now };
  return target ? { status: 'active', since: now, target } : { status: 'waiting' };
}

export function clickModule(
  module: ShipModule,
  state: ModuleState,
  target: string | undefined,
  now: number,
): ModuleState {
  switch (state.status) {
    case 'idle':
      return start(module, target, now);
    case 'waiting':
      return IDLE;
    case 'active':
      return { ...state, status: 'stopping' };
    case 'stopping':
      return state;
  }
}

/** 离这一轮结束还有多久（毫秒） */
export const cycleLeft = (module: ShipModule, since: number, now: number): number =>
  module.cycle - ((now - since) % module.cycle);

/** 目标变化之后：解锁的目标上装备立刻停，等目标的装备对新目标启动 */
export function retarget(
  module: ShipModule,
  state: ModuleState,
  locked: readonly string[],
  active: string | undefined,
  now: number,
): ModuleState {
  if (state.status === 'waiting') return active ? start(module, active, now) : state;
  if (isRunning(state) && state.target && !locked.includes(state.target)) return IDLE;
  return state;
}

/** 一开始在运行的装备；只锁定了一个目标时，打第二个目标的也打第一个 */
export const openingStates = (
  modules: readonly ShipModule[],
  locked: readonly string[],
  now: number,
): ModuleState[] =>
  modules.map((module) => {
    if (module.opening === undefined) return IDLE;
    if (module.opening === 'self') return start(module, undefined, now);
    const target = locked[module.opening] ?? locked[0];
    return target ? start(module, target, now) : IDLE;
  });

export interface Health {
  shield: number;
  armor: number;
  hull: number;
}

const ORE_ICONS = /asteroid|^harvestablecloud$/;
/** 恒星、行星、卫星、虫洞 */
const UNLOCKABLE_GROUPS = new Set([6, 7, 8, 988]);

/** 行星之类的天体不能锁定 */
export const canLock = (object: SampleObject): boolean => !UNLOCKABLE_GROUPS.has(object.groupID);

/** 编造的血量，同一个对象总是一样；先掉护盾，再掉装甲，最后掉结构。矿石和气云没有血量 */
export function healthOf(object: SampleObject): Health | undefined {
  if (ORE_ICONS.test(object.icon) || !canLock(object)) return undefined;
  if (object.kind === 'structure' || object.kind === 'other')
    return { shield: 1, armor: 1, hull: 1 };
  let hash = 7;
  for (const char of object.id) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  // 0 到 2.4：每满 1 掉完一层
  const lost = (hash % 241) / 100;
  const left = (layer: number) =>
    Math.round(Math.min(1, Math.max(0, layer + 1 - lost)) * 100) / 100;
  return { shield: left(0), armor: left(1), hull: left(2) };
}
