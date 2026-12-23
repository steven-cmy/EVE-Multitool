import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { ESI_BASE } from './constants';
import { esiFetch } from './rateLimit';
import type { EsiGet } from './types';

export interface KillmailSource {
  fetchKillmail(id: number, hash: string): Promise<BattleKillmail>;
}

/** 前期准备：只做 ESI 公开 killmail 适配，不负责列表发现/分页。 */
export const esiKillmailSource: KillmailSource = {
  async fetchKillmail(id, hash) {
    const response = await esiFetch(`${ESI_BASE}/killmails/${id}/${hash}/?datasource=tranquility`);
    if (!response.ok) {
      throw new Error(`killmail ${id} HTTP ${response.status}`);
    }
    const raw = (await response.json()) as EsiGet<'/killmails/{killmail_id}/{killmail_hash}'>;
    return {
      killmailID: raw.killmail_id,
      hash,
      time: raw.killmail_time,
      solarSystemID: raw.solar_system_id,
      position: raw.victim.position,
      victim: {
        characterID: raw.victim.character_id,
        corporationID: raw.victim.corporation_id,
        allianceID: raw.victim.alliance_id,
        shipTypeID: raw.victim.ship_type_id,
        damageTaken: raw.victim.damage_taken,
      },
      attackers: raw.attackers.map((attacker) => ({
        characterID: attacker.character_id,
        corporationID: attacker.corporation_id,
        allianceID: attacker.alliance_id,
        shipTypeID: attacker.ship_type_id,
        damageDone: attacker.damage_done,
        finalBlow: attacker.final_blow,
      })),
    };
  },
};
