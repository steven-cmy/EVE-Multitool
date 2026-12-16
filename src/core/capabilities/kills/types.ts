/** 击杀数据（zKill / ESI killmail 归一化后）的类型，战报等模块共用。 */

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
  /** 受害者的物品（装备、货舱，摧毁加掉落，按类型合并）；只有后端击杀库给，用来自己估价 */
  items?: { typeID: number; quantity: number }[];
  victim: {
    characterID?: number;
    corporationID?: number;
    allianceID?: number;
    /** 参加势力战争时的势力 */
    factionID?: number;
    shipTypeID: number;
    damageTaken: number;
  };
  attackers: {
    characterID?: number;
    corporationID?: number;
    allianceID?: number;
    factionID?: number;
    shipTypeID?: number;
    damageDone: number;
    finalBlow: boolean;
  }[];
}
