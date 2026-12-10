import { estimateShipValue } from './shipValue';
import type { BattleKill, BattleKillmail } from './types';

/**
 * 把原始 killmail 归一化成 BR 用的击杀。
 * ISK 以 zKill 给的 `totalValue` 为准；没有 zkb 的击杀（后端历史归档、只走 ESI）用舰体估价，估不出就是 0。
 */
export function normalizeKill(
  killmail: BattleKillmail,
  shipValue: (shipTypeID: number) => number = estimateShipValue,
): BattleKill {
  const iskValue = killmail.zkb?.totalValue ?? shipValue(killmail.victim.shipTypeID);
  return { ...killmail, iskValue };
}

export function normalizeKills(
  killmails: BattleKillmail[],
  shipValue: (shipTypeID: number) => number = estimateShipValue,
): BattleKill[] {
  return killmails.map((killmail) => normalizeKill(killmail, shipValue));
}
