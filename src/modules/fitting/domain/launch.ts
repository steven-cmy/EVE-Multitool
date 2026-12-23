/**
 * 放出无人机 / 舰载机的限制分配（纯函数，Worker 和界面共用）。
 *
 * 数量单位统一是“架”：无人机受带宽和可控数量限制；舰载机按中队占发射管，
 * 一个发射管最多放一个中队（`squadronSize` 架），轻型 / 支援 / 重型各有发射管上限。
 * 多种类型按装配里的顺序分配。
 */

/** 建筑的发射管只能放 Standup 舰载机，舰船的只能放普通舰载机，所以分开算 */
export type FighterClass =
  'light' | 'support' | 'heavy' | 'standupLight' | 'standupSupport' | 'standupHeavy';

export interface LaunchLimits {
  /** 舰船无人机带宽 */
  bandwidth: number;
  /** 角色可同时控制的无人机数量（Drones 技能） */
  maxDrones: number;
  /** 舰载机发射管数量 */
  tubes: number;
  /** typeID → 每架无人机占用带宽 */
  droneBandwidth: Record<number, number>;
  /** typeID → 一个中队的最大架数 */
  squadronSize: Record<number, number>;
  /** 舰船对每类舰载机开放的发射管数量 */
  classTubes: Partial<Record<FighterClass, number>>;
  /** typeID → 舰载机类别 */
  fighterClass: Record<number, FighterClass>;
}

export interface Stack {
  typeID: number;
  quantity: number;
  /** 突变无人机的键（见 model.ts 的 droneKey）；没有时用 typeID */
  key?: string;
}

export interface Allocation {
  /** typeID（突变无人机为它的键）→ 实际放出的架数 */
  counts: Record<string, number>;
  /** 同上 → 其它类型保持不变时，这一类型最多能放出的架数 */
  max: Record<string, number>;
}

const keyOf = (stack: Stack): string => stack.key ?? String(stack.typeID);

const wanted = (requested: Record<string, number>, stack: Stack): number =>
  Math.max(0, Math.round(requested[keyOf(stack)] ?? 0));

/** `limits` 未知（引擎还没算完）时只按库存限制 */
const unlimited = (stacks: Stack[], requested: Record<string, number>): Allocation => ({
  counts: Object.fromEntries(
    stacks.map((s) => [keyOf(s), Math.min(s.quantity, wanted(requested, s))]),
  ),
  max: Object.fromEntries(stacks.map((s) => [keyOf(s), s.quantity])),
});

export function allocateDrones(
  stacks: Stack[],
  requested: Record<string, number>,
  limits: LaunchLimits | undefined,
): Allocation {
  if (!limits) {
    return unlimited(stacks, requested);
  }
  const perDrone = (typeID: number): number => limits.droneBandwidth[typeID] ?? 0;
  const fit = (stack: Stack, slots: number, bandwidth: number): number => {
    const each = perDrone(stack.typeID);
    const byBandwidth = each > 0 ? Math.floor(bandwidth / each + 1e-9) : stack.quantity;
    return Math.max(0, Math.min(stack.quantity, slots, byBandwidth));
  };

  const counts: Record<string, number> = {};
  let slots = limits.maxDrones;
  let bandwidth = limits.bandwidth;
  for (const stack of stacks) {
    const count = Math.min(wanted(requested, stack), fit(stack, slots, bandwidth));
    counts[keyOf(stack)] = count;
    slots -= count;
    bandwidth -= count * perDrone(stack.typeID);
  }

  const max: Record<string, number> = {};
  for (const stack of stacks) {
    const own = counts[keyOf(stack)]!;
    max[keyOf(stack)] = fit(stack, slots + own, bandwidth + own * perDrone(stack.typeID));
  }
  return { counts, max };
}

export function allocateFighters(
  stacks: Stack[],
  requested: Record<string, number>,
  limits: LaunchLimits | undefined,
): Allocation {
  if (!limits) {
    return unlimited(stacks, requested);
  }
  const size = (typeID: number): number => Math.max(1, limits.squadronSize[typeID] ?? 1);

  const counts: Record<string, number> = {};
  let tubes = limits.tubes;
  const classTubes = { ...limits.classTubes };
  const free = (typeID: number): number => {
    const group = limits.fighterClass[typeID];
    return group ? Math.min(tubes, classTubes[group] ?? 0) : tubes;
  };
  const occupy = (typeID: number, used: number) => {
    tubes -= used;
    const group = limits.fighterClass[typeID];
    if (group) {
      classTubes[group] = (classTubes[group] ?? 0) - used;
    }
  };
  for (const stack of stacks) {
    const each = size(stack.typeID);
    const count = Math.max(
      0,
      Math.min(stack.quantity, wanted(requested, stack), free(stack.typeID) * each),
    );
    counts[keyOf(stack)] = count;
    occupy(stack.typeID, Math.ceil(count / each));
  }

  const max: Record<string, number> = {};
  for (const stack of stacks) {
    const each = size(stack.typeID);
    const own = Math.ceil(counts[keyOf(stack)]! / each);
    occupy(stack.typeID, -own);
    max[keyOf(stack)] = Math.max(0, Math.min(stack.quantity, free(stack.typeID) * each));
    occupy(stack.typeID, own);
  }
  return { counts, max };
}
