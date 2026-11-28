/**
 * 工业计算的常量。
 *
 * 来源与日期（2026-11-28，见第三阶段方案 I2 与 fixtures/industry 的说明）：
 * - NPC 空间站设施税默认 0.25%
 * - SCC 附加费 4%（EVE University 2026-10）
 * - Alpha 克隆税 0.25%（只有 Alpha 收）
 * - 技能属性：Industry 440（每级 -4%）、Advanced Industry 1961（每级 -3%）
 *
 * 这些数字会随游戏版本变化，集中放在这里方便以后修改。
 */

export const FACILITY_TAX_NPC_DEFAULT = 0.0025;
export const SCC_SURCHARGE = 0.04;
export const ALPHA_TAX = 0.0025;

export const INDUSTRY_SKILL_TYPE_ID = 3380;
export const ADVANCED_INDUSTRY_SKILL_TYPE_ID = 3388;
export const INDUSTRY_TIME_ATTRIBUTE_ID = 440;
export const ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID = 1961;

/** 工程建筑的 typeID（SDE 属性 2600/2601/2602 挂在这些物品上） */
export const STRUCTURE_TYPE_IDS = {
  npc: null,
  raitaru: 35825,
  azbel: 35826,
  sotiyo: 35827,
} as const;

export type StructureKind = keyof typeof STRUCTURE_TYPE_IDS;
