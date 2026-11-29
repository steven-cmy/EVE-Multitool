import type { BattleKill, BattleKillmail } from './types';

/** 把原始 killmail 归一化成 BR 用的击杀；iskValue 由调用方提供估值函数。 */
export function normalizeKill(
  killmail: BattleKillmail,
  shipValue: (shipTypeID: number) => number = () => 0,
): BattleKill {
  return {
    ...killmail,
    iskValue: shipValue(killmail.victim.shipTypeID),
  };
}

export function normalizeKills(
  killmails: BattleKillmail[],
  shipValue?: (shipTypeID: number) => number,
): BattleKill[] {
  return killmails.map((killmail) => normalizeKill(killmail, shipValue));
}
