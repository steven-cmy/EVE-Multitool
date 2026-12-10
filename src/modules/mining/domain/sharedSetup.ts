/**
 * 采矿工具所有类别（矿石、冰、月矿、气云）共用的一份配置：技能来源、数量、指挥爆发、舱容量等。
 * 各类别独有的（舰船、模块、增幅器、植入体）也记在同一份里，只是各用各的字段。
 */
import { reactive, watch } from 'vue';
import type { BurstId } from '@/modules/mining/domain/harvest/catalog';
import type { CrystalChoice } from '@/modules/mining/domain/setup';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';

export const STORAGE_KEY = 'mining-setup-v1';
/** 合并前采集工具单独存的配置，读到后迁移进来 */
export const LEGACY_HARVEST_KEY = 'harvest-setup-v1';

export interface Setup {
  profileId: string;
  profileChosen: boolean;
  manualLevels: Record<number, number>;
  /** 采矿与冰各记一艘船：冰采集器只有少数舰船装得上 */
  shipOre: number;
  shipIce: number;
  moduleOre: number | undefined;
  moduleIce: number | undefined;
  /** 气云采集：舰船、模块、植入体 */
  shipGas: number;
  moduleGas: number | undefined;
  implantGas: number;
  /** undefined＝按舰船槽位能装的最多个数 */
  count: number | undefined;
  /** 'auto'、'none' 或晶体 typeID */
  crystal: CrystalChoice;
  upgradeOre: number;
  upgradeIce: number;
  upgradeCount: number;
  implantMain: number;
  implantMichi: number;
  burst: BurstId;
  burstStrength: number;
  extraM3PerHour: number;
  manualHold: number | undefined;
  roundTripMinutes: number;
  haulCapacity: number;
}

export const DEFAULT_SETUP: Setup = {
  profileId: MANUAL_SOURCE_ID,
  profileChosen: false,
  manualLevels: {},
  shipOre: 22544, // Hulk
  shipIce: 37135, // Endurance
  moduleOre: undefined,
  moduleIce: undefined,
  shipGas: 32880, // Venture
  moduleGas: undefined,
  implantGas: 0,
  count: undefined,
  crystal: 'auto',
  upgradeOre: 0,
  upgradeIce: 0,
  upgradeCount: 2,
  implantMain: 0,
  implantMichi: 0,
  burst: 'none',
  burstStrength: 1,
  extraM3PerHour: 0,
  manualHold: undefined,
  roundTripMinutes: 0,
  haulCapacity: 0,
};

const BURSTS: BurstId[] = ['none', 'optimization', 'efficiency'];

const readJson = (key: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

const num = (value: unknown, fallback: number) =>
  value !== null && value !== '' && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : fallback;
const optional = (value: unknown) =>
  value !== undefined && value !== null && Number.isFinite(Number(value)) && Number(value) > 0
    ? Number(value)
    : undefined;

const levels = (value: unknown): Record<number, number> =>
  value && typeof value === 'object' ? { ...(value as Record<number, number>) } : {};

export const readSetup = (): Setup => {
  const current = readJson(STORAGE_KEY);
  const legacy = readJson(LEGACY_HARVEST_KEY);
  // 旧采集配置只补当前配置里没有的项：气云自己的舰船、模块、植入体，以及还没选过的共用项
  const parsed: Record<string, unknown> = { ...current };
  if (legacy) {
    const fill = (key: string, from: string = key) => {
      if (parsed[key] === undefined && legacy[from] !== undefined) parsed[key] = legacy[from];
    };
    fill('shipGas', 'shipId');
    fill('moduleGas', 'moduleId');
    fill('implantGas', 'implantId');
    if (parsed.profileChosen !== true && legacy.profileChosen === true) {
      parsed.profileChosen = true;
      parsed.profileId = legacy.profileId;
    }
    for (const key of ['count', 'burst', 'burstStrength', 'manualHold']) fill(key);
    if (parsed.manualLevels === undefined) parsed.manualLevels = legacy.manualLevels;
  }
  const manualLevels = levels(parsed.manualLevels);
  // 采矿与采集的手填技能等级互不冲突（按技能 ID 区分），旧采集里的补进来
  if (legacy) for (const [id, value] of Object.entries(levels(legacy.manualLevels))) manualLevels[Number(id)] ??= value;
  return normalizeSetup({ ...parsed, manualLevels });
};

/** 把读到的任意对象整理成合法配置，缺的、坏的项用默认值 */
export const normalizeSetup = (parsed: Record<string, unknown>): Setup => {
  return {
    profileId: typeof parsed.profileId === 'string' ? parsed.profileId : MANUAL_SOURCE_ID,
    profileChosen: parsed.profileChosen === true,
    manualLevels: levels(parsed.manualLevels),
    shipOre: num(parsed.shipOre, DEFAULT_SETUP.shipOre),
    shipIce: num(parsed.shipIce, DEFAULT_SETUP.shipIce),
    moduleOre: optional(parsed.moduleOre),
    moduleIce: optional(parsed.moduleIce),
    shipGas: num(parsed.shipGas, DEFAULT_SETUP.shipGas),
    moduleGas: optional(parsed.moduleGas),
    implantGas: num(parsed.implantGas, 0),
    count: optional(parsed.count),
    crystal:
      parsed.crystal === 'none' || parsed.crystal === 'auto'
        ? parsed.crystal
        : (optional(parsed.crystal) ?? 'auto'),
    upgradeOre: num(parsed.upgradeOre, 0),
    upgradeIce: num(parsed.upgradeIce, 0),
    upgradeCount: Math.min(5, Math.max(0, num(parsed.upgradeCount, 2))),
    implantMain: num(parsed.implantMain, 0),
    implantMichi: num(parsed.implantMichi, 0),
    burst: BURSTS.includes(parsed.burst as BurstId) ? (parsed.burst as BurstId) : 'none',
    burstStrength: Math.min(5, Math.max(0.1, num(parsed.burstStrength, 1))),
    extraM3PerHour: Math.max(0, num(parsed.extraM3PerHour, 0)),
    manualHold: optional(parsed.manualHold),
    roundTripMinutes: Math.max(0, num(parsed.roundTripMinutes, 0)),
    haulCapacity: Math.max(0, num(parsed.haulCapacity, 0)),
  };
};

let shared: Setup | undefined;

/** 所有面板共用同一个响应式对象，改动立刻写回本机存储 */
export const sharedSetup = (): Setup => {
  if (!shared) {
    shared = reactive<Setup>(readSetup()) as Setup;
    watch(
      shared,
      () => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(shared));
          localStorage.removeItem(LEGACY_HARVEST_KEY);
        } catch {
          // 忽略存储错误
        }
      },
      { deep: true },
    );
  }
  return shared;
};

/** 仅测试用：丢掉已建立的共享对象 */
export const resetSharedSetup = () => {
  shared = undefined;
};
