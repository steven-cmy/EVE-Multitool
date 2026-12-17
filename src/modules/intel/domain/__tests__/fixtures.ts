import type { BattleKillmail } from '@/core/capabilities/kills/types';

/** 攻击者 0 表示 NPC（没有角色 ID）；受害者默认是军团 900 的 800+id */
export const kill = (
  id: number,
  options: { attackers: number[]; victim?: number; time?: string; system?: number },
): BattleKillmail => ({
  killmailID: id,
  hash: '',
  time: options.time ?? '2026-12-01T12:00:00Z',
  solarSystemID: options.system ?? 31000001,
  victim: {
    characterID: options.victim ?? 800,
    corporationID: 900,
    shipTypeID: 587,
    damageTaken: 1,
  },
  attackers: options.attackers.map((characterID) => ({
    characterID: characterID || undefined,
    corporationID: characterID ? 500 : undefined,
    damageDone: 1,
    finalBlow: false,
  })),
});
