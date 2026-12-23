/** 母星数据（public/sde/starbases.json，由 scripts/starbases.mjs 从 SDE 生成） */

/** 电磁、热能、动能、爆炸 */
export const DAMAGE_TYPES = ['em', 'thermal', 'kinetic', 'explosive'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export interface FuelRow {
  typeID: number;
  perHour: number;
}

export interface CharterRow extends FuelRow {
  factionID: number;
  minSecurity: number;
}

/** 控制塔对一类炮台的加成（百分比；cycle 为负就是射得更快） */
export interface WeaponBonus {
  damage?: number;
  optimal?: number;
  falloff?: number;
  cycle?: number;
  velocity?: number;
}

/** 炮台的武器数值。炮有 optimal / falloff，导弹有 velocity / flightTime（都是弹药数值的倍率） */
export interface Weapon {
  /** 射击间隔（毫秒） */
  cycle: number;
  /** 伤害倍率 */
  damage: number;
  /** 最大锁定距离（米） */
  lockRange: number;
  chargeGroups: number[];
  chargeSize?: number;
  optimal?: number;
  falloff?: number;
  velocity?: number;
  flightTime?: number;
}

export interface Ammo {
  typeID: number;
  groupID: number;
  /** 按 DAMAGE_TYPES 的顺序 */
  damage: number[];
  size?: number;
  /** 炮的最佳射程倍率 */
  range?: number;
  /** 导弹速度（米/秒）和飞行时间（毫秒） */
  velocity?: number;
  flightTime?: number;
  faction?: boolean;
}

export interface ControlTower {
  typeID: number;
  /** 1 小、2 中、3 大 */
  size: number;
  cpu: number;
  power: number;
  shield: number;
  armor: number;
  hull: number;
  /** 护盾承伤比例，按 DAMAGE_TYPES 的顺序；0.75 即 25% 抗性 */
  resonance: number[];
  /** 普通燃料舱容量，燃料块和宪章共用（m³） */
  fuelBay: number;
  /** 锶包合物舱容量（m³） */
  strontiumBay: number;
  /** 炮台分组 → 加成；旧索引没有 */
  bonuses?: Record<string, WeaponBonus>;
  fuel: FuelRow;
  strontium: FuelRow;
  charters: CharterRow[];
}

export interface StarbaseStructure {
  typeID: number;
  groupID: number;
  cpu: number;
  power: number;
  /** 能锚定的最高、最低安全等级；没有就是不限 */
  securityMax?: number;
  securityMin?: number;
  /** 护盾强化阵列的承伤倍率，按 DAMAGE_TYPES 的顺序 */
  resonance?: number[];
  weapon?: Weapon;
}

export interface StarbasesFile {
  groups: Record<string, Record<string, string>>;
  towers: ControlTower[];
  structures: StarbaseStructure[];
  /** 燃料的单位体积（m³） */
  volumes: Record<string, number>;
  /** 炮台能用的弹药；旧索引没有 */
  ammo?: Ammo[];
}

export interface StarbaseData extends StarbasesFile {
  towerByID: Map<number, ControlTower>;
  structureByID: Map<number, StarbaseStructure>;
}

export const buildStarbaseData = (file: StarbasesFile): StarbaseData => ({
  ...file,
  towerByID: new Map(file.towers.map((tower) => [tower.typeID, tower])),
  structureByID: new Map(file.structures.map((row) => [row.typeID, row])),
});
