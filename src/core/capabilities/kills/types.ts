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

/** 受害者装配位上的一项（`flag` 是 ESI 的槽位/舱室编号） */
export interface FitItem {
  flag: number;
  typeID: number;
  quantity: number;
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
  /** 受害者的装配；只有后端击杀库在要求时给 */
  fit?: FitItem[];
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
