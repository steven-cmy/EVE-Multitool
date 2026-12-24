import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import { npcStationTax, type FacilityType, type RigType, type SecurityType } from './yield';

const STORAGE_KEY = 'reprocess-params-v2';

export type OreVariant = 'all' | 'raw' | 'compressed';

/** 在哪里精炼、用谁的技能：精炼页和生产计划共用一份 */
export interface RefiningSettings {
  facility: FacilityType;
  /** NPC 空间站的设备效率（0.3~0.5） */
  stationEfficiency: number;
  rig: RigType;
  security: SecurityType;
  /** 0 / 0.01 / 0.02 / 0.04 */
  implant: number;
  /** NPC 站有效声望（个人与军团较高者，含 Connections） */
  standing: number;
  /** 玩家建筑的税率，小数 */
  tax: number;
  /** 共用档案里的角色 id，或 'manual' */
  profileId: string;
  /** 用户是否在下拉里手选过来源（没选过就按登录状态给默认口径） */
  profileChosen: boolean;
  /** 手动输入时：精炼技能 typeID → 等级 */
  manualLevels: Record<number, number>;
  variant: OreVariant;
}

export const defaultRefiningSettings = (): RefiningSettings => ({
  facility: 'npc',
  stationEfficiency: 0.5,
  rig: 'none',
  security: 'high',
  implant: 0,
  standing: 0,
  tax: 0.05,
  profileId: MANUAL_SOURCE_ID,
  profileChosen: false,
  manualLevels: {},
  variant: 'all',
});

export function parseRefiningSettings(raw: unknown): RefiningSettings {
  const fallback = defaultRefiningSettings();
  if (!raw || typeof raw !== 'object') return fallback;
  const parsed = raw as Partial<RefiningSettings>;
  const number = (value: unknown, other: number) => (Number.isFinite(Number(value)) ? Number(value) : other);
  const oneOf = <T extends string>(value: unknown, list: readonly T[], other: T): T => list.find((entry) => entry === value) ?? other;
  return {
    facility: oneOf(parsed.facility, ['npc', 'athanor', 'tatara', 'upwell'], fallback.facility),
    stationEfficiency: Math.min(0.5, Math.max(0.3, number(parsed.stationEfficiency, 0.5))),
    rig: oneOf(parsed.rig, ['none', 't1', 't2'], fallback.rig),
    security: oneOf(parsed.security, ['high', 'low', 'null'], fallback.security),
    implant: [0, 0.01, 0.02, 0.04].includes(Number(parsed.implant)) ? Number(parsed.implant) : 0,
    standing: number(parsed.standing, 0),
    tax: Math.min(1, Math.max(0, number(parsed.tax, 0.05))),
    profileId: typeof parsed.profileId === 'string' ? parsed.profileId : fallback.profileId,
    // 旧数据没有这个标记：存的不是 manual 就说明当时是用户手选的
    profileChosen:
      typeof parsed.profileChosen === 'boolean'
        ? parsed.profileChosen
        : typeof parsed.profileId === 'string' && parsed.profileId !== MANUAL_SOURCE_ID,
    manualLevels: parsed.manualLevels && typeof parsed.manualLevels === 'object' ? parsed.manualLevels : {},
    variant: oneOf(parsed.variant, ['all', 'raw', 'compressed'], fallback.variant),
  };
}

/** NPC 站按声望算税，建筑用手填税率 */
export const refiningTax = (settings: Pick<RefiningSettings, 'facility' | 'standing' | 'tax'>): number =>
  settings.facility === 'npc' ? npcStationTax(settings.standing) : settings.tax;

const read = (): RefiningSettings => {
  try {
    return parseRefiningSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return defaultRefiningSettings();
  }
};

export const useRefiningSettings = defineStore('RefiningSettings', () => {
  const params = ref(read());
  watch(
    params,
    (value) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      } catch {
        // 忽略存储错误
      }
    },
    { deep: true },
  );
  return { params };
});
