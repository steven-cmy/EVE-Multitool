/**
 * PI 技能对殖民地的影响。出处：EVE University Wiki「Skills:Planet Management」「Planetary buildings」
 * 「Planetary Industry」。写明哪些能被 SDE 核实：
 *
 * - 指挥中心基础（0 级）CPU 1675 tf / 电力 6000 MW：SDE typeDogma（2254 的属性 48 / 11）实测一致。
 * - 1–5 级的 CPU / 电力是 Wiki 表（游戏里升级数值不在 SDE 里），标“Wiki 值”。
 * - Command Center Upgrades：N 级才能把指挥中心升到 N 级（Wiki）。
 * - Interplanetary Consolidation：每级多一颗可建殖民地的行星，初始 1 颗，最多 6（Wiki）。
 * - Remote Sensing：1/3/5/7/9 光年内可扫描（Wiki）。
 * - Planetology / Advanced Planetology：只提高扫描资源图的精度，没有可计算的数值。
 * - Customs Code Expertise：高安 POCO 税率每级 −1%（Wiki），见 tax.ts。
 */

/** SDE 里 Planet Management 组（1241）的技能 typeID，以及税技能 */
export const PI_SKILL = {
  commandCenterUpgrades: 2505,
  interplanetaryConsolidation: 2495,
  remoteSensing: 13279,
  planetology: 2406,
  advancedPlanetology: 2403,
  customsCodeExpertise: 33467,
} as const;

export const PI_SKILL_IDS: number[] = Object.values(PI_SKILL);

export interface CommandCenterLevel {
  level: number;
  /** CPU tf */
  cpu: number;
  /** 电力 MW */
  power: number;
  /** true：数值来自 SDE；false：Wiki 值 */
  fromSde: boolean;
}

export const COMMAND_CENTER_LEVELS: readonly CommandCenterLevel[] = [
  { level: 0, cpu: 1675, power: 6000, fromSde: true },
  { level: 1, cpu: 7057, power: 9000, fromSde: false },
  { level: 2, cpu: 12136, power: 12000, fromSde: false },
  { level: 3, cpu: 17215, power: 15000, fromSde: false },
  { level: 4, cpu: 21315, power: 17000, fromSde: false },
  { level: 5, cpu: 25415, power: 19000, fromSde: false },
];

const clampLevel = (level: number) => Math.min(5, Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)));

/** 技能等级决定的最高指挥中心等级 */
export const maxCommandCenterLevel = (commandCenterUpgrades: number): number => clampLevel(commandCenterUpgrades);

export const commandCenterAt = (level: number): CommandCenterLevel => COMMAND_CENTER_LEVELS[clampLevel(level)]!;

/** 最多能同时殖民几颗行星：1 + Interplanetary Consolidation 等级（上限 6） */
export const maxColonies = (interplanetaryConsolidation: number): number => 1 + clampLevel(interplanetaryConsolidation);

/** Remote Sensing 的扫描距离（光年）：1/3/5/7/9，0 级不能扫描 */
export const remoteSensingRangeLy = (remoteSensing: number): number => {
  const level = clampLevel(remoteSensing);
  return level === 0 ? 0 : level * 2 - 1;
};

/** 一个殖民地里 ECU 提取头数上限（Wiki：最多 10 个，每个头 CPU 110 / 电力 550） */
export const MAX_EXTRACTOR_HEADS = 10;

/** 其它建筑的 CPU / 电力（Wiki「Planetary buildings」；基础 / 高级 / 高科技工厂在 SDE 里核实过，见 graph.ts） */
export const PIN_LOAD = {
  extractorControlUnit: { cpu: 400, power: 2600 },
  extractorHead: { cpu: 110, power: 550 },
  launchpad: { cpu: 3600, power: 700 },
  storage: { cpu: 500, power: 700 },
} as const;

/** 链路（Wiki 实测公式）：电力 10 + 0.15/km，CPU 15 + 0.2/km */
export const linkLoad = (km: number): { cpu: number; power: number } => ({
  cpu: 15 + 0.2 * km,
  power: 10 + 0.15 * km,
});
