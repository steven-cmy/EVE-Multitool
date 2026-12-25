/**
 * 行星开发（PI）配方图：由 SDE 的 planetSchematics 表构建，纯函数。
 *
 * 层级不靠写死物品 id，而是从配方推出来：不是任何配方产物的物品是 P0（原材料），
 * 其余物品的层级 = 1 + 它的输入里最高的层级。SDE 实测（2026-12-02）：
 *   P1：1 种输入 3000 → 20，周期 1800 秒（基础工厂）
 *   P2：2 种 P1 各 40 → 5，周期 3600 秒（高级工厂）
 *   P3：2 或 3 种 P2 各 10 → 3，周期 3600 秒（高级工厂）
 *   P4：3 种输入（6/6/6 或 6/40/6，后者含一份 P1）→ 1，周期 3600 秒（高科技工厂）
 * 配方概览见 EVE University Wiki「Planetary Industry」「Planetary Commodities」（仅引用出处）。
 */
import type { Localized, SdePlanetSchematic } from '@/core/sde/types';

export type Tier = 0 | 1 | 2 | 3 | 4;

export interface SchematicIO {
  typeID: number;
  quantity: number;
}

export interface Schematic {
  id: number;
  /** 一个周期的秒数 */
  cycleTime: number;
  name: Localized;
  inputs: SchematicIO[];
  output: SchematicIO;
  /** 能装这条配方的工厂建筑 typeID */
  pins: number[];
}

export interface PiGraph {
  schematics: Schematic[];
  /** 产物 typeID → 生产它的配方 */
  byOutput: Map<number, Schematic>;
  /** typeID → 层级（P0..P4），只含图里出现过的物品 */
  tier: Map<number, Tier>;
}

/** 行星工厂建筑 typeID 里的高科技工厂（只能建在贫瘠 / 温和行星上）：SDE 配方 pins 里的 2475、2482 */
export const HIGH_TECH_PINS = [2475, 2482];

export function buildPiGraph(records: readonly SdePlanetSchematic[]): PiGraph {
  const schematics: Schematic[] = [];
  for (const record of records) {
    const inputs = record.types.filter((t) => t.isInput).map((t) => ({ typeID: t.typeID, quantity: t.quantity }));
    const outputs = record.types.filter((t) => !t.isInput);
    // 每条配方只有一个产物；不是就跳过，避免把图弄坏
    if (outputs.length !== 1 || inputs.length === 0) continue;
    schematics.push({
      id: record.schematicID,
      cycleTime: record.cycleTime,
      name: record.name,
      inputs,
      output: { typeID: outputs[0]!.typeID, quantity: outputs[0]!.quantity },
      pins: record.pins,
    });
  }
  schematics.sort((a, b) => a.id - b.id);

  const byOutput = new Map(schematics.map((s) => [s.output.typeID, s]));
  const tier = new Map<number, Tier>();
  const visiting = new Set<number>();
  const tierOf = (typeID: number): number => {
    const known = tier.get(typeID);
    if (known !== undefined) return known;
    const schematic = byOutput.get(typeID);
    if (!schematic || visiting.has(typeID)) return 0;
    visiting.add(typeID);
    const value = 1 + Math.max(...schematic.inputs.map((input) => tierOf(input.typeID)));
    visiting.delete(typeID);
    tier.set(typeID, Math.min(4, value) as Tier);
    return value;
  };
  for (const schematic of schematics) {
    tierOf(schematic.output.typeID);
    for (const input of schematic.inputs) {
      if (!byOutput.has(input.typeID)) tier.set(input.typeID, 0);
    }
  }
  return { schematics, byOutput, tier };
}

export const tierOf = (graph: PiGraph, typeID: number): Tier => graph.tier.get(typeID) ?? 0;

/** 图里所有 P0 的 typeID，升序 */
export const rawMaterials = (graph: PiGraph): number[] =>
  [...graph.tier].filter(([, tier]) => tier === 0).map(([typeID]) => typeID).sort((a, b) => a - b);

/** 指定层级的产物（升序） */
export const productsOfTier = (graph: PiGraph, tier: Tier): number[] =>
  [...graph.tier].filter(([, t]) => t === tier).map(([typeID]) => typeID).sort((a, b) => a - b);

export type FacilityKind = 'basic' | 'advanced' | 'highTech';

/**
 * 工厂种类按产物层级定：P1 基础、P2 与 P3 高级、P4 高科技。
 * 建筑的 CPU / 电力需求来自 SDE（typeDogma 的 cpu 属性 49、power 属性 15，2026-12-02 实测）：
 * 基础 200 / 800，高级 500 / 700，高科技 1100 / 400；与 EVE University Wiki「Planetary buildings」一致。
 */
export const facilityOfTier = (tier: Tier): FacilityKind | undefined =>
  tier === 1 ? 'basic' : tier === 2 || tier === 3 ? 'advanced' : tier === 4 ? 'highTech' : undefined;

export const FACILITY_LOAD: Record<FacilityKind, { cpu: number; power: number }> = {
  basic: { cpu: 200, power: 800 },
  advanced: { cpu: 500, power: 700 },
  highTech: { cpu: 1100, power: 400 },
};

/** 每小时一个工厂满负荷的产出（单位/小时） */
export const outputPerHour = (schematic: Schematic): number =>
  (schematic.output.quantity * 3600) / schematic.cycleTime;

/** 默认哪些自产中间品要出口 + 进口：P2 及以上（P0 提取与 P1 加工通常在同一颗行星） */
export const DEFAULT_SHIPPED_FROM: Tier = 2;
