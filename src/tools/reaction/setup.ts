/**
 * 反应工具的设置：技能来源、设施（Athanor / Tatara、星系、税、最多 3 个改装件）、销售税与经纪费。
 * 与图纸类工具的 blueprintSetup 分开存：反应的建筑和改装件用的是另一套属性。
 */
import { reactive, watch } from 'vue';
import { MANUAL_SOURCE_ID } from '../reprocess/skills';
import { MAX_REACTION_RIGS, REACTION_STRUCTURES, getReactionRigDefs, type ReactionStructure } from './reaction';

export const REACTION_SETUP_KEY = 'reaction-setup-v1';
/** 默认星系：夹具 05 的 Oijanen（低安）；高安不能做反应，所以默认不选 Jita */
export const DEFAULT_REACTION_SYSTEM_ID = 30000186;

export interface ReactionSetup {
  profileId: string;
  profileChosen: boolean;
  manualLevels: Record<number, number>;
  structure: ReactionStructure;
  systemId: number;
  /** 设施税 %（建筑主人设置；夹具 05 里是 2.5） */
  taxPercent: number;
  /** 已装的改装件 typeID（最多 3 个，不重复） */
  rigs: number[];
  /** 销售税 % / 经纪费 %（默认与市场分析的套利设置一致） */
  salesTaxPercent: number;
  brokerPercent: number;
}

export const DEFAULT_REACTION_SETUP: ReactionSetup = {
  profileId: MANUAL_SOURCE_ID,
  profileChosen: false,
  manualLevels: {},
  structure: 'athanor',
  systemId: DEFAULT_REACTION_SYSTEM_ID,
  taxPercent: 2.5,
  rigs: [],
  salesTaxPercent: 7.5,
  brokerPercent: 3,
};

const num = (value: unknown, fallback: number, min: number, max: number): number =>
  value !== null && value !== '' && Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Number(value))) : fallback;

export const parseReactionSetup = (raw: unknown): ReactionSetup => {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const levels = Object.fromEntries(
    Object.entries(p.manualLevels && typeof p.manualLevels === 'object' ? (p.manualLevels as Record<string, unknown>) : {}).filter(
      ([key, value]) => Number.isInteger(Number(key)) && typeof value === 'number',
    ),
  ) as Record<number, number>;
  const rigIds = new Set(getReactionRigDefs().map((def) => def.typeID));
  const rigs = Array.isArray(p.rigs)
    ? [...new Set(p.rigs.map(Number).filter((id) => rigIds.has(id)))].slice(0, MAX_REACTION_RIGS)
    : [];
  return {
    profileId: typeof p.profileId === 'string' ? p.profileId : MANUAL_SOURCE_ID,
    profileChosen: p.profileChosen === true,
    manualLevels: levels,
    structure: REACTION_STRUCTURES.includes(p.structure as ReactionStructure) ? (p.structure as ReactionStructure) : 'athanor',
    systemId: Math.floor(num(p.systemId, DEFAULT_REACTION_SYSTEM_ID, 1, Number.MAX_SAFE_INTEGER)),
    taxPercent: num(p.taxPercent, DEFAULT_REACTION_SETUP.taxPercent, 0, 100),
    rigs,
    salesTaxPercent: num(p.salesTaxPercent, DEFAULT_REACTION_SETUP.salesTaxPercent, 0, 100),
    brokerPercent: num(p.brokerPercent, DEFAULT_REACTION_SETUP.brokerPercent, 0, 100),
  };
};

const read = (): ReactionSetup => {
  try {
    return parseReactionSetup(JSON.parse(localStorage.getItem(REACTION_SETUP_KEY) ?? 'null'));
  } catch {
    return parseReactionSetup(undefined);
  }
};

let shared: ReactionSetup | undefined;

export const reactionSetup = (): ReactionSetup => {
  if (!shared) {
    shared = reactive<ReactionSetup>(read()) as ReactionSetup;
    watch(
      shared,
      () => {
        try {
          localStorage.setItem(REACTION_SETUP_KEY, JSON.stringify(shared));
        } catch {
          // 忽略存储错误
        }
      },
      { deep: true },
    );
  }
  return shared;
};

export const resetReactionSetup = () => {
  shared = undefined;
};
