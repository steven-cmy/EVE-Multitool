import type { SampleObject } from './samples';

/** 预览里自己船上的装备：真实类型和循环时间（毫秒）；targeted 的要有目标才能启动 */
export interface ShipModule {
  typeID: number;
  cycle: number;
  targeted: boolean;
}

export const SHIP_MODULES: readonly ShipModule[] = [
  { typeID: 2889, cycle: 3750, targeted: true }, // 200mm 自动加农炮 II
  { typeID: 13003, cycle: 6000, targeted: true }, // 小型能量中和器 II
  { typeID: 448, cycle: 5000, targeted: true }, // 跃迁扰频器 II
  { typeID: 527, cycle: 5000, targeted: true }, // 停滞缠绕光束 II
  { typeID: 440, cycle: 10_000, targeted: false }, // 5MN 微型跃迁推进器 II
  { typeID: 1183, cycle: 6000, targeted: false }, // 小型装甲维修器 II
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

/** 一开始在运行的装备：火炮和扰频器打当前目标，中和器打第二个目标，推进器开着 */
export function openingStates(locked: readonly string[], now: number): ModuleState[] {
  const targets = [locked[0], locked[1] ?? locked[0], locked[0]];
  return SHIP_MODULES.map((module, index) => {
    if (module.targeted ? targets[index] : module.typeID === 440)
      return start(module, targets[index], now);
    return IDLE;
  });
}

export interface Health {
  shield: number;
  armor: number;
  hull: number;
}

const ASTEROID_ICONS = /^asteroid/;
const PLANET_GROUP = 7;

/** 行星之类的天体不能锁定 */
export const canLock = (object: SampleObject): boolean => object.groupID !== PLANET_GROUP;

/** 编造的血量，同一个对象总是一样；先掉护盾，再掉装甲，最后掉结构。小行星没有血量 */
export function healthOf(object: SampleObject): Health | undefined {
  if (ASTEROID_ICONS.test(object.icon) || !canLock(object)) return undefined;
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
