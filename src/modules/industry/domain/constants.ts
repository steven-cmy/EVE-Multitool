/**
 * 工业计算的常量。
 *
 * 来源与日期（2026-11-28，见第三阶段方案 I2 与 __tests__/fixtures/industry 的说明）：
 * - NPC 空间站设施税默认 0.25%
 * - SCC 附加费 4%（EVE University 2026-10）
 * - ME / TE 研究的 SCC 附加费是基准的一半，2%（官方「Exploration & Industry Balance Rework」，2025-07-18）
 * - Alpha 克隆税 0.25%（只有 Alpha 收）
 * - Exordium 工业税 5%：官方 23.02 补丁说明列了制造、ME / TE 研究、发明，没有拷贝和反应
 * - 技能属性：Industry 440（每级 -4%）、Advanced Industry 1961（每级 -3%）
 *
 * 这些数字会随游戏版本变化，集中放在这里方便以后修改。
 */

export const FACILITY_TAX_NPC_DEFAULT = 0.0025;
export const SCC_SURCHARGE = 0.04;
/** 材料效率 / 时间效率研究的 SCC 附加费 */
export const SCC_SURCHARGE_RESEARCH = SCC_SURCHARGE / 2;
export const ALPHA_TAX = 0.0025;
/** Exordium（新手星域）的工业税，按 EIV（科研任务按任务费基数）收 */
export const EXORDIUM_TAX = 0.05;
export const EXORDIUM_REGION_ID = 10001004;

/** 活动名用 ESI 成本指数的写法 */
const EXORDIUM_ACTIVITIES: ReadonlySet<string> = new Set([
  'manufacturing',
  'researching_material_efficiency',
  'researching_time_efficiency',
  'invention',
  'reverse_engineering',
]);

export const sccSurchargeOf = (activity: string): number =>
  activity === 'researching_material_efficiency' || activity === 'researching_time_efficiency'
    ? SCC_SURCHARGE_RESEARCH
    : SCC_SURCHARGE;

/**
 * 某星域里某活动的 Exordium 工业税率；星系还没读到时星域传 undefined，不收。
 */
export const exordiumTaxOf = (activity: string, regionID: number | undefined): number =>
  regionID === EXORDIUM_REGION_ID && EXORDIUM_ACTIVITIES.has(activity)
    ? EXORDIUM_TAX
    : 0;

export const INDUSTRY_SKILL_TYPE_ID = 3380;
export const ADVANCED_INDUSTRY_SKILL_TYPE_ID = 3388;
export const INDUSTRY_TIME_ATTRIBUTE_ID = 440;
export const ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID = 1961;

/**
 * 蓝图要求的技能里，每级缩短制造时间的那些（SDE 属性 1982，单位 %）。
 * 取自 SDE 3857798，全部带这个属性的技能都在这里；没列出的技能不影响时间。
 */
export const REQUIRED_SKILL_TIME_PERCENT: Readonly<Record<number, number>> = {
  // 高级小型 / 工业 / 中型 / 大型 / 旗舰舰船建造、前哨建造
  3395: -1, 3396: -1, 3397: -1, 3398: -1, 77725: -1, 3400: -1,
  // 科学技能（数据核心对应的那些）
  11433: -1, 11441: -1, 11442: -1, 11443: -1, 11444: -1, 11445: -1, 11446: -1, 11447: -1, 11448: -1,
  11449: -1, 11450: -1, 11451: -1, 11452: -1, 11453: -1, 11454: -1, 11455: -1, 11529: -1,
  52307: -1, 81050: -1, 81896: -2,
};

/**
 * 工程建筑的 typeID（SDE 属性 2600/2601/2602 挂在这些物品上）。
 * 这里保持写死：键（raitaru / azbel / sotiyo）是存进用户设置的建筑种类，对应界面文案和每种建筑的后备数值，
 * 不是单纯的物品清单；属性 2601 / 2602 在 Fortizar 上也有，Athanor 没有任何可区分的属性，
 * 所以不能靠属性筛选。2026-12-02 版 SDE 的 Engineering Complex 组（1404）正好是这三个，Refinery 组（1406）是 Athanor / Tatara。
 * 建筑的加成数值运行时仍然读 SDE（getEngineeringBonuses）。
 */
export const STRUCTURE_TYPE_IDS = {
  npc: null,
  raitaru: 35825,
  azbel: 35826,
  sotiyo: 35827,
} as const;

export type StructureKind = keyof typeof STRUCTURE_TYPE_IDS;
