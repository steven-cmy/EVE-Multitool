/**
 * 制造工具的设置：技能来源、设施（NPC / Raitaru / Azbel / Sotiyo、星系、税、最多 3 个工程改装件）、
 * Alpha、销售税与经纪费。改动即写回本机存储；蓝图、流程数、ME / TE 等各次计算的输入另存（industry-params）。
 *
 * 首次读取时，若还没有本设置，会从旧的 industry-params 里带过来建筑 / 星系 / 税 / Alpha / 技能等级，
 * 老用户升级后不用重填。
 */
import { reactive, watch } from 'vue';
import { FACILITY_TAX_NPC_DEFAULT, STRUCTURE_TYPE_IDS, type StructureKind } from './constants';
import { MAX_MANUFACTURING_RIGS } from './rigs';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';

export const INDUSTRY_SETUP_KEY = 'industry-setup-v1';
const LEGACY_PARAMS_KEY = 'industry-params';
export const JITA_SYSTEM_ID = 30000142;

export const INDUSTRY_STRUCTURES = Object.keys(STRUCTURE_TYPE_IDS) as StructureKind[];

export interface IndustrySetup {
  profileId: string;
  profileChosen: boolean;
  /** 手填 / 预设的技能等级：技能 typeID → 等级 */
  manualLevels: Record<number, number>;
  structure: StructureKind;
  systemId: number;
  /** 选定的玩家建筑 typeID（由生产地点写入）；没有工程加成的建筑 structure 是 npc，但仍能装改装件 */
  facilityTypeId?: number;
  /** 设施税 %（NPC 缺省 0.25，玩家建筑由主人设置，只能手填） */
  taxPercent: number;
  alpha: boolean;
  /** 已装改装件 typeID（最多 3 个，不重复；NPC 空间站没有改装件） */
  rigs: number[];
  /** 销售税 % / 经纪费 %（默认与市场分析的套利设置一致） */
  salesTaxPercent: number;
  brokerPercent: number;
}

export const DEFAULT_INDUSTRY_SETUP: IndustrySetup = {
  profileId: MANUAL_SOURCE_ID,
  profileChosen: false,
  manualLevels: {},
  structure: 'npc',
  systemId: JITA_SYSTEM_ID,
  taxPercent: FACILITY_TAX_NPC_DEFAULT * 100,
  alpha: false,
  rigs: [],
  salesTaxPercent: 7.5,
  brokerPercent: 3,
};

const num = (value: unknown, fallback: number, min: number, max: number): number =>
  value !== null && value !== '' && Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Number(value))) : fallback;

export const parseIndustrySetup = (raw: unknown): IndustrySetup => {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const levels = Object.fromEntries(
    Object.entries(p.manualLevels && typeof p.manualLevels === 'object' ? (p.manualLevels as Record<string, unknown>) : {}).filter(
      ([key, value]) => Number.isInteger(Number(key)) && typeof value === 'number',
    ),
  ) as Record<number, number>;
  const rigs = Array.isArray(p.rigs)
    ? [...new Set(p.rigs.map(Number).filter((id) => Number.isInteger(id) && id > 0))].slice(0, MAX_MANUFACTURING_RIGS)
    : [];
  const structure = INDUSTRY_STRUCTURES.includes(p.structure as StructureKind) ? (p.structure as StructureKind) : 'npc';
  return {
    profileId: typeof p.profileId === 'string' ? p.profileId : MANUAL_SOURCE_ID,
    profileChosen: p.profileChosen === true,
    manualLevels: levels,
    structure,
    systemId: Math.floor(num(p.systemId, JITA_SYSTEM_ID, 1, Number.MAX_SAFE_INTEGER)),
    facilityTypeId: Number.isInteger(p.facilityTypeId) ? (p.facilityTypeId as number) : undefined,
    taxPercent: num(p.taxPercent, DEFAULT_INDUSTRY_SETUP.taxPercent, 0, 100),
    alpha: p.alpha === true,
    rigs: structure === 'npc' && !p.facilityTypeId ? [] : rigs,
    salesTaxPercent: num(p.salesTaxPercent, DEFAULT_INDUSTRY_SETUP.salesTaxPercent, 0, 100),
    brokerPercent: num(p.brokerPercent, DEFAULT_INDUSTRY_SETUP.brokerPercent, 0, 100),
  };
};

/** 旧页面把设施和技能存在 industry-params 里：Industry 440 / Advanced Industry 1961 的等级转成手填等级 */
export const INDUSTRY_SKILL_IDS = { industry: 3380, advancedIndustry: 3388 } as const;

export const migrateLegacyParams = (legacy: unknown): IndustrySetup => {
  const p = (legacy && typeof legacy === 'object' ? legacy : {}) as Record<string, unknown>;
  const manualLevels: Record<number, number> = {};
  if (typeof p.industrySkill === 'number') manualLevels[INDUSTRY_SKILL_IDS.industry] = num(p.industrySkill, 5, 0, 5);
  if (typeof p.advancedIndustrySkill === 'number') {
    manualLevels[INDUSTRY_SKILL_IDS.advancedIndustry] = num(p.advancedIndustrySkill, 5, 0, 5);
  }
  return parseIndustrySetup({
    manualLevels,
    structure: p.structure ?? p.structureKind,
    systemId: p.systemId,
    taxPercent: p.taxPercent,
    alpha: p.alpha,
  });
};

const read = (): IndustrySetup => {
  try {
    const stored = localStorage.getItem(INDUSTRY_SETUP_KEY);
    if (stored) return parseIndustrySetup(JSON.parse(stored));
    const legacy = localStorage.getItem(LEGACY_PARAMS_KEY);
    return legacy ? migrateLegacyParams(JSON.parse(legacy)) : parseIndustrySetup(undefined);
  } catch {
    return parseIndustrySetup(undefined);
  }
};

let shared: IndustrySetup | undefined;

export const industrySetup = (): IndustrySetup => {
  if (!shared) {
    shared = reactive<IndustrySetup>(read()) as IndustrySetup;
    watch(
      shared,
      () => {
        try {
          localStorage.setItem(INDUSTRY_SETUP_KEY, JSON.stringify(shared));
        } catch {
          // 忽略存储错误
        }
      },
      { deep: true },
    );
  }
  return shared;
};
