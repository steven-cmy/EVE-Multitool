/**
 * 精炼物品分类与批量取整（纯函数，无网络）。
 * 分组 id 与取整规则由 SDE 实测（2026-12）：
 * - 矿石每份 100 个（portionSize 100），压缩矿同样 100 个一组，产出与未压缩一致；
 * - 冰矿与压缩冰每份 1 个；
 * - 旧的“Batch Compressed”矿 portionSize 为 1 但材料是 100 个的量，已淘汰，不列出（避免价值虚高 100 倍）。
 */

export type ReprocessKind = 'ore' | 'ice' | 'moon' | 'scrap' | 'other';

export const ASTEROID_CATEGORY_ID = 25;
export const ICE_GROUP_ID = 465;
/** Ubiquitous / Common / Uncommon / Rare / Exceptional Moon Asteroids */
export const MOON_GROUP_IDS: readonly number[] = [1884, 1920, 1921, 1922, 1923];

/** 小行星分类下的分组属于哪一类（冰、月矿、其余按普通矿） */
export function kindOfAsteroidGroup(groupID: number): 'ore' | 'ice' | 'moon' {
  if (groupID === ICE_GROUP_ID) return 'ice';
  return MOON_GROUP_IDS.includes(groupID) ? 'moon' : 'ore';
}

/** 淘汰的“批量压缩矿”：用英文名判断（SDE 只有名字能区分） */
export const isBatchCompressedName = (englishName: string | undefined): boolean =>
  /^batch compressed /i.test(englishName ?? '');

/**
 * 给定数量能精炼出几份：每份 portionSize 个，不足一份的余数无法精炼。
 * 返回完整份数与剩余个数（剩余部分留在机库里）。
 */
export function splitPortions(
  quantity: number,
  portionSize: number,
): { portions: number; leftover: number } {
  const size = Number.isFinite(portionSize) && portionSize > 0 ? Math.floor(portionSize) : 1;
  const qty = Number.isFinite(quantity) && quantity > 0 ? Math.floor(quantity) : 0;
  const portions = Math.floor(qty / size);
  return { portions, leftover: qty - portions * size };
}

export interface OutputLine {
  typeID: number;
  quantity: number;
}

/** 把多份产出合并成总量（同一物品相加） */
export function mergeOutputs(lines: readonly OutputLine[]): OutputLine[] {
  const totals = new Map<number, number>();
  for (const line of lines) {
    totals.set(line.typeID, (totals.get(line.typeID) ?? 0) + line.quantity);
  }
  return [...totals].map(([typeID, quantity]) => ({ typeID, quantity })).sort((a, b) => a.typeID - b.typeID);
}
