/**
 * 共用档案（纯类型，无 Vue 依赖）：设施、角色、价格。
 * 各工业工具和之后的生产计划页共用同一套档案，只有数据与 store，界面在各工具里接入。
 */
import type { MarketLocation } from '@/api/market/source';
import type { PriceMethod } from '@/tools/market/priceMethod';
import type { StructureKind } from '../constants';

/** 研究类先不做 */
export type Activity = 'manufacturing' | 'reaction' | 'invention' | 'copying';

export type FacilityStructure = StructureKind | 'athanor' | 'tatara';

export interface FacilityProfile {
  id: string;
  name: string;
  structure: FacilityStructure;
  /** 星系：决定安全等级和成本指数 */
  systemID: number;
  /** 最多 3 个改装件 typeID，加成读 SDE */
  rigs: number[];
  /** 设施税，小数（0.0025 = 0.25%）。玩家建筑只能手填；NPC 缺省用 0.25% */
  taxByActivity: Partial<Record<Activity, number>>;
}

export type SkillPreset = 'all0' | 'all5' | 'custom';

export interface CharacterProfile {
  id: string;
  name: string;
  /** typeID → 等级；`preset` 不是 custom 时由预设决定，这里只在 custom 时有意义 */
  skills: Record<number, number>;
  preset: SkillPreset;
  alpha: boolean;
  /** 会计 / 经纪关系技能等级，用于销售税与经纪费 */
  accounting: number;
  brokerRelations: number;
  source: 'preset' | 'manual' | 'esi';
  /** source 为 esi 时对应的角色 */
  characterID?: number;
}

export interface PriceSide {
  location: MarketLocation;
  side: 'sell' | 'buy';
  method: PriceMethod;
}

export interface PriceProfile {
  id: string;
  name: string;
  materials: PriceSide;
  products: PriceSide & { salesTax?: number; brokerFee?: number };
  /** 用户手改某物价格：typeID → 单价 */
  overrides: Record<number, number>;
}

export type ProfileKind = 'facility' | 'character' | 'price';
