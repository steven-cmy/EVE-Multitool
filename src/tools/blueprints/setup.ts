/**
 * 图纸类工具（研究 / 复制 / 发明 / 逆向工程）共用的一份配置：技能来源、设施（建筑、星系、税、改装件）、Alpha。
 * 改动即写回本机存储；各工具自己的输入（蓝图、等级、份数等）另存。
 */
import { reactive, watch } from 'vue';
import { FACILITY_TAX_NPC_DEFAULT } from '../industry/constants';
import { SCIENCE_STRUCTURES, type ScienceStructure } from './science';
import { MANUAL_SOURCE_ID } from '../reprocess/skills';

export const BLUEPRINT_SETUP_KEY = 'blueprint-setup-v1';
export const JITA_SYSTEM_ID = 30000142;

export interface BlueprintSetup {
  profileId: string;
  profileChosen: boolean;
  manualLevels: Record<number, number>;
  structure: ScienceStructure;
  systemId: number;
  /** 设施税（%） */
  taxPercent: number;
  alpha: boolean;
  /** 改装件基础时间加成（%，负数；0 = 没装），按所在星系安等放大 */
  rigTimePercent: number;
  /** 改装件基础费用加成（%，负数） */
  rigCostPercent: number;
}

export const DEFAULT_BLUEPRINT_SETUP: BlueprintSetup = {
  profileId: MANUAL_SOURCE_ID,
  profileChosen: false,
  manualLevels: {},
  structure: 'npc',
  systemId: JITA_SYSTEM_ID,
  taxPercent: FACILITY_TAX_NPC_DEFAULT * 100,
  alpha: false,
  rigTimePercent: 0,
  rigCostPercent: 0,
};

const num = (value: unknown, fallback: number, min: number, max: number): number =>
  value !== null && value !== '' && Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Number(value))) : fallback;

export const parseBlueprintSetup = (raw: unknown): BlueprintSetup => {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const levels = Object.fromEntries(
    Object.entries(p.manualLevels && typeof p.manualLevels === 'object' ? (p.manualLevels as Record<string, unknown>) : {}).filter(
      ([key, value]) => Number.isInteger(Number(key)) && typeof value === 'number',
    ),
  ) as Record<number, number>;
  return {
    profileId: typeof p.profileId === 'string' ? p.profileId : MANUAL_SOURCE_ID,
    profileChosen: p.profileChosen === true,
    manualLevels: levels,
    structure: SCIENCE_STRUCTURES.includes(p.structure as ScienceStructure) ? (p.structure as ScienceStructure) : 'npc',
    systemId: Math.floor(num(p.systemId, JITA_SYSTEM_ID, 1, Number.MAX_SAFE_INTEGER)),
    taxPercent: num(p.taxPercent, DEFAULT_BLUEPRINT_SETUP.taxPercent, 0, 100),
    alpha: p.alpha === true,
    rigTimePercent: num(p.rigTimePercent, 0, -100, 0),
    rigCostPercent: num(p.rigCostPercent, 0, -100, 0),
  };
};

const read = (): BlueprintSetup => {
  try {
    return parseBlueprintSetup(JSON.parse(localStorage.getItem(BLUEPRINT_SETUP_KEY) ?? 'null'));
  } catch {
    return parseBlueprintSetup(undefined);
  }
};

let shared: BlueprintSetup | undefined;

export const blueprintSetup = (): BlueprintSetup => {
  if (!shared) {
    shared = reactive<BlueprintSetup>(read()) as BlueprintSetup;
    watch(
      shared,
      () => {
        try {
          localStorage.setItem(BLUEPRINT_SETUP_KEY, JSON.stringify(shared));
        } catch {
          // 忽略存储错误
        }
      },
      { deep: true },
    );
  }
  return shared;
};

export const resetBlueprintSetup = () => {
  shared = undefined;
};
