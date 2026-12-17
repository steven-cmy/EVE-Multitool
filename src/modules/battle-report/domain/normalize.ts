import { dropNpcAttackers } from './engagement';
import { estimateKillValue, estimateShipValue, killValueSource } from './killValue';
import type { BattleKill, BattleKillmail } from './types';

/**
 * 把原始 killmail 归一化成 BR 用的击杀。
 * ISK：有 zkb 用 zKill 的 `totalValue`；没有时按全部物品算（默认 Jita 最优卖价）；
 * 再算不出用舰体平均价，还没有就是 0。取自哪里记在 `valueSource`。
 */
export function normalizeKill(
  killmail: BattleKillmail,
  shipValue: (shipTypeID: number) => number = estimateShipValue,
): BattleKill {
  const iskValue =
    killmail.zkb?.totalValue ??
    estimateKillValue(killmail) ??
    shipValue(killmail.victim.shipTypeID);
  return dropNpcAttackers({
    ...killmail,
    iskValue,
    valueSource: killValueSource(killmail, shipValue),
  });
}

export function normalizeKills(
  killmails: BattleKillmail[],
  shipValue: (shipTypeID: number) => number = estimateShipValue,
): BattleKill[] {
  return killmails.map((killmail) => normalizeKill(killmail, shipValue));
}
