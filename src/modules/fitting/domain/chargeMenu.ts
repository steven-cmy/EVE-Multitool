import { chargeFits } from './model';
import { compareMeta, metaGroupRank, type MetaEntry } from './metaSort';

/** 能装弹药的装备：可用弹药组和弹药尺寸 */
export interface ChargeModule {
  groups: number[];
  size?: number;
}

export interface ChargeCandidate extends MetaEntry {
  typeID: number;
  groupID: number;
  size?: number;
  /** 市场分组从根到叶的 id */
  marketPath: number[];
  /** 属性 120：射程倍率 */
  rangeMultiplier?: number;
  /** 属性 517：失准倍率 */
  falloffMultiplier?: number;
  /** 属性 37 × 281：导弹速度和飞行时间（毫秒） */
  velocity?: number;
  flightTime?: number;
}

const GROUP_ATTRIBUTES = [604, 605, 606, 609, 610];

/** 所有装备共用的弹药组 */
export function commonChargeGroups(modules: readonly ChargeModule[]): number[] {
  const [first, ...rest] = modules;
  return first ? first.groups.filter((id) => rest.every((entry) => entry.groups.includes(id))) : [];
}

const fitsModule = (module: ChargeModule, charge: ChargeCandidate): boolean => {
  const attributes = new Map<number, number>(
    module.groups.map((group, index) => [GROUP_ATTRIBUTES[index]!, group]),
  );
  if (module.size !== undefined) {
    attributes.set(128, module.size);
  }
  return chargeFits({ attributes }, charge);
};

/** 0：炮台弹药（按射程倍率）；1：导弹（按射程）；2：没有射程 */
const rangeKey = (charge: ChargeCandidate): [number, number, number] => {
  if (charge.rangeMultiplier !== undefined || charge.falloffMultiplier !== undefined) {
    return [0, charge.rangeMultiplier ?? 1, charge.falloffMultiplier ?? 1];
  }
  const range = ((charge.velocity ?? 0) * (charge.flightTime ?? 0)) / 1000;
  return range > 0 ? [0, range, 0] : [1, 0, 0];
};

/** 有射程的由远到近，没有射程的排在后面按 meta、名字 */
export const compareCharge = (lang?: string) => {
  const byMeta = compareMeta(lang);
  return (a: ChargeCandidate, b: ChargeCandidate): number => {
    const x = rangeKey(a);
    const y = rangeKey(b);
    return x[0] - y[0] || y[1] - x[1] || y[2] - x[2] || byMeta(a, b);
  };
};

/** 所有装备都能装的弹药，已排序 */
export function usableCharges(
  modules: readonly ChargeModule[],
  candidates: readonly ChargeCandidate[],
  lang?: string,
): ChargeCandidate[] {
  if (modules.length === 0) {
    return [];
  }
  return candidates
    .filter((charge) => modules.every((module) => fitsModule(module, charge)))
    .sort(compareCharge(lang));
}

/** 弹药子菜单里的一组 */
export interface ChargeGroup<T> {
  /** 市场分组 id；没有市场分组的归为 0 */
  id: number;
  charges: T[];
}

/**
 * 按物品分组分子菜单：取所有弹药市场路径的公共部分，下一层就是分组
 * （例如 混合弹药 下的 标准 / 高级磁轨炮 / 势力）。只有一组时返回 undefined。
 * 组按其中最靠前的 meta 类别排序，组内保持传入的顺序。
 */
export function groupCharges<T extends { meta: number; marketPath: readonly number[] }>(
  charges: readonly T[],
): ChargeGroup<T>[] | undefined {
  const paths = charges.map((charge) => charge.marketPath).filter((path) => path.length > 0);
  let common = 0;
  while (paths.length > 0 && paths.every((path) => path[common] === paths[0]![common])) {
    if (paths[0]![common] === undefined) break;
    common++;
  }
  const groups = new Map<number, T[]>();
  for (const charge of charges) {
    const path = charge.marketPath;
    const id = path[common] ?? path[path.length - 1] ?? 0;
    const list = groups.get(id);
    if (list) list.push(charge);
    else groups.set(id, [charge]);
  }
  if (groups.size < 2) {
    return undefined;
  }
  const rank = (list: T[]) => Math.min(...list.map((charge) => metaGroupRank(charge.meta)));
  return [...groups]
    .map(([id, list]) => ({ id, charges: list }))
    .sort((a, b) => rank(a.charges) - rank(b.charges));
}
