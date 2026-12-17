import { dropNpcAttackers } from './engagement';
import { estimateKillValue, estimateShipValue } from './killValue';
import type { BattleKill, BattleKillmail } from './types';

/**
 * 把原始 killmail 归一化成 BR 用的击杀。
 * ISK：有物品清单的击杀按全部物品算我们自己的估价（默认 Jita 最优卖价）；算不出时用 zKill 的 `totalValue`；
 * 两者都没有就用舰体平均价，再没有就是 0。
 */
export function normalizeKill(
  killmail: BattleKillmail,
  shipValue: (shipTypeID: number) => number = estimateShipValue,
): BattleKill {
  const iskValue =
    estimateKillValue(killmail) ??
    killmail.zkb?.totalValue ??
    shipValue(killmail.victim.shipTypeID);
  return dropNpcAttackers({ ...killmail, iskValue });
}

export function normalizeKills(
  killmails: BattleKillmail[],
  shipValue: (shipTypeID: number) => number = estimateShipValue,
): BattleKill[] {
  return killmails.map((killmail) => normalizeKill(killmail, shipValue));
}
