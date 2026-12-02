import { FACILITY_TAX_NPC_DEFAULT } from '../constants';
import type { CharacterProfile, FacilityProfile, PriceProfile, ProfileKind } from './types';

const JITA_SYSTEM_ID = 30000142;
const THE_FORGE_REGION_ID = 10000002;
const JITA_4_4_STATION_ID = 60003760;

export const defaultFacility = (): FacilityProfile => ({
  id: 'default-facility',
  name: 'NPC · Jita',
  structure: 'npc',
  systemID: JITA_SYSTEM_ID,
  rigs: [],
  taxByActivity: { manufacturing: FACILITY_TAX_NPC_DEFAULT },
});

export const defaultCharacter = (): CharacterProfile => ({
  id: 'default-character',
  name: 'All skills V',
  skills: {},
  preset: 'all5',
  alpha: false,
  accounting: 0,
  brokerRelations: 0,
  source: 'preset',
});

export const defaultPrice = (): PriceProfile => ({
  id: 'default-price',
  name: 'Jita',
  materials: {
    location: { regionId: THE_FORGE_REGION_ID, stationId: JITA_4_4_STATION_ID },
    side: 'sell',
    method: 'best',
  },
  products: {
    location: { regionId: THE_FORGE_REGION_ID, stationId: JITA_4_4_STATION_ID },
    side: 'sell',
    method: 'best',
  },
  overrides: {},
});

/** 旧工业页（`industry-params`，localStorage）里保存的字段 */
export interface LegacyIndustryParams {
  structureKind?: string;
  systemId?: number;
  taxPercent?: number;
  alpha?: boolean;
  industrySkill?: number;
  advancedIndustrySkill?: number;
  materialBasis?: string;
}

const INDUSTRY_SKILL = 3380;
const ADVANCED_INDUSTRY_SKILL = 3388;
const STRUCTURES = new Set(['npc', 'raitaru', 'azbel', 'sotiyo', 'athanor', 'tatara']);
const clampLevel = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(5, Math.max(0, Math.round(value)))
    : fallback;

export const MIGRATED_IDS = {
  facility: 'migrated-facility',
  character: 'migrated-character',
  price: 'migrated-price',
} as const;

/**
 * 旧的单页参数 → 新档案（一次性迁移，纯函数）。
 * 旧数据不删：旧工业页在被新页替换前仍在读它。
 */
export const migrateLegacyParams = (raw: unknown) => {
  const old = (raw && typeof raw === 'object' ? raw : {}) as LegacyIndustryParams;
  const facility: FacilityProfile = {
    ...defaultFacility(),
    id: MIGRATED_IDS.facility,
    name: 'Imported',
    structure: STRUCTURES.has(old.structureKind ?? '')
      ? (old.structureKind as FacilityProfile['structure'])
      : 'npc',
    systemID:
      typeof old.systemId === 'number' && old.systemId > 0 ? old.systemId : JITA_SYSTEM_ID,
    taxByActivity: {
      manufacturing:
        typeof old.taxPercent === 'number' && old.taxPercent >= 0
          ? old.taxPercent / 100
          : FACILITY_TAX_NPC_DEFAULT,
    },
  };
  const character: CharacterProfile = {
    ...defaultCharacter(),
    id: MIGRATED_IDS.character,
    name: 'Imported',
    preset: 'custom',
    skills: {
      [INDUSTRY_SKILL]: clampLevel(old.industrySkill, 5),
      [ADVANCED_INDUSTRY_SKILL]: clampLevel(old.advancedIndustrySkill, 5),
    },
    alpha: old.alpha === true,
    source: 'manual',
  };
  const price: PriceProfile = {
    ...defaultPrice(),
    id: MIGRATED_IDS.price,
    name: 'Imported',
    materials: {
      ...defaultPrice().materials,
      side: old.materialBasis === 'buyBest' ? 'buy' : 'sell',
    },
  };
  return { facility, character, price };
};

const STRING_ID = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** 导入 JSON 时的最小校验：只接受带 id/name 的对象，类别由调用方指定 */
export const isProfile = (kind: ProfileKind, value: unknown): boolean => {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (!STRING_ID(v.id) || !STRING_ID(v.name)) return false;
  switch (kind) {
    case 'facility':
      return typeof v.systemID === 'number' && Array.isArray(v.rigs) && v.rigs.length <= 3;
    case 'character':
      return typeof v.skills === 'object' && v.skills !== null && typeof v.alpha === 'boolean';
    case 'price':
      return typeof v.materials === 'object' && typeof v.products === 'object';
  }
};
