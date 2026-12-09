import type { BattleKill, BattleKillmail } from './types';

/**
 * 把原始 killmail 归一化成 BR 用的击杀。
 * ISK 以 zKill 给的 `totalValue` 为准；只有 ESI 数据（没有 zkb）时才用调用方提供的估值函数，没有就是 0。
 */
export function normalizeKill(
  killmail: BattleKillmail,
  shipValue?: (shipTypeID: number) => number,
): BattleKill {
  const iskValue = shipValue
    ? shipValue(killmail.victim.shipTypeID)
    : (killmail.zkb?.totalValue ?? 0);
  return { ...killmail, iskValue };
}

export function normalizeKills(
  killmails: BattleKillmail[],
  shipValue?: (shipTypeID: number) => number,
): BattleKill[] {
  return killmails.map((killmail) => normalizeKill(killmail, shipValue));
}
