/**
 * 行星海关（POCO）进出口税。来源：EVE University Wiki「Planetary Industry」的 Base Costs 与 Import/Export formulas。
 *
 *   出口费 = 基础价 × 税率 ×（从指挥中心发射再 × 1.5；从发射台出口不乘）
 *   进口费 = 基础价 × 税率 × 0.5
 *
 * 基础价按层级：P0 5 / P1 400 / P2 7,200 / P3 60,000 / P4 1,200,000 ISK（每个单位）。
 * 这组数在 SDE 里也有：物品 dogma 属性 1640（importTaxMultiplier）、1641（exportTaxMultiplier）
 * 抽样 Water 400、Superconductors 7200、Condensates 60000、Broadcast Node 1200000，2026-12-02 实测一致。
 * 高安 POCO：税率 = 10% + 玩家税 − 1% × Customs Code Expertise 等级（Wiki 同页；低安 / 0.0 / 虫洞该技能无效）。
 */
import type { Tier } from './graph';

export const TAX_BASE_BY_TIER: Record<Tier, number> = {
  0: 5,
  1: 400,
  2: 7200,
  3: 60000,
  4: 1_200_000,
};

export const IMPORT_FACTOR = 0.5;
export const COMMAND_CENTER_EXPORT_FACTOR = 1.5;
/** 高安 NPC 基础税率（百分数） */
export const HIGHSEC_NPC_TAX_PERCENT = 10;

export interface TaxSettings {
  /** 海关税率（百分数，已含 NPC 部分） */
  ratePercent: number;
  /** 出口走指挥中心发射（费用 ×1.5），否则走发射台 */
  viaCommandCenter: boolean;
}

export const exportFeePerUnit = (tier: Tier, tax: TaxSettings): number =>
  TAX_BASE_BY_TIER[tier] *
  (tax.ratePercent / 100) *
  (tax.viaCommandCenter ? COMMAND_CENTER_EXPORT_FACTOR : 1);

export const importFeePerUnit = (tier: Tier, tax: TaxSettings): number =>
  TAX_BASE_BY_TIER[tier] * (tax.ratePercent / 100) * IMPORT_FACTOR;

/** 高安 POCO 的实际税率（百分数）：10 + 玩家税 − 技能等级，不低于 0 */
export const highsecPocoRatePercent = (playerTaxPercent: number, customsCodeExpertise: number): number =>
  Math.max(0, HIGHSEC_NPC_TAX_PERCENT + playerTaxPercent - Math.min(5, Math.max(0, customsCodeExpertise)));
