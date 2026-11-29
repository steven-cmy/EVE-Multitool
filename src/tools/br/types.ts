/** Battle Report 归一化模型（前期准备，不包含 UI）。 */
export interface BattleKillmail {
  killmailID: number;
  hash: string;
  time: string;
  solarSystemID: number;
  victim: {
    characterID?: number;
    corporationID?: number;
    allianceID?: number;
    shipTypeID: number;
    damageTaken: number;
  };
  attackers: {
    characterID?: number;
    corporationID?: number;
    allianceID?: number;
    shipTypeID?: number;
    damageDone: number;
    finalBlow: boolean;
  }[];
}

export interface BattleKill extends BattleKillmail {
  iskValue: number;
}

export interface BattleSide {
  key: string;
  name: string;
  allianceID?: number;
  corporationIDs: number[];
  kills: number;
  losses: number;
  iskLost: number;
  damageDone: number;
}

export interface BattleReport {
  id: string;
  name: string;
  startedAt?: string;
  endedAt?: string;
  kills: BattleKill[];
  sides: BattleSide[];
}
