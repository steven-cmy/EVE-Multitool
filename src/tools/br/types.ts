/** Battle Report 归一化模型。 */

export interface ZkbInfo {
  totalValue: number;
  points: number;
  npc: boolean;
  solo: boolean;
  awox: boolean;
  /** 最近的天体或空间站 */
  locationID?: number;
  labels: string[];
}

export interface BattleKillmail {
  killmailID: number;
  hash: string;
  time: string;
  solarSystemID: number;
  /** 受害者死亡位置（米，相对星系原点）；ESI 只给受害者 */
  position?: { x: number; y: number; z: number };
  /** zKill 附带的信息；只走 ESI 时没有 */
  zkb?: ZkbInfo;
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
