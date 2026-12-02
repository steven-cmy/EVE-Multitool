/**
 * 共用档案（纯类型，无 Vue 依赖）：设施、角色、价格。
 * 各工业工具和之后的生产计划页共用同一套档案，只有数据与 store，界面在各工具里接入。
 */
import type { MarketLocation } from '@/api/market/source';
import type { PriceMethod } from '@/tools/market/priceMethod';
import type { StructureKind } from '../constants';
import type { ReactionKind } from '@/tools/reaction/reaction';
import type { BaseMaterial } from '../manufacturing';
import type { RigProduct } from '../rigs';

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

// ---------------------------------------------------------------------------
// 生产计划（plan/ 下全部是纯函数，不依赖 Vue / Pinia / axios）
// ---------------------------------------------------------------------------

/** 买 / 造 / 自动。按物品 typeID 存（同一个物品在计划里所有位置共用一个选择，不按路径） */
export type NodeMethod = 'buy' | 'build' | 'auto';

export type JobKind = 'manufacturing' | 'reaction' | 'invention' | 'copying';

/** 一张 T2 蓝图由哪张 T1 蓝图发明（SDE 发明活动） */
export interface InventionSource {
  t1BlueprintTypeID: number;
  t2BlueprintTypeID: number;
  /** SDE 发明产物的基础概率 */
  baseProbability: number;
  /** SDE 发明产物数量 = 出图基础流程数 */
  baseRuns: number;
  /** 每次尝试消耗的数据核心 */
  datacores: BaseMaterial[];
  inventionSeconds: number;
  /** T1 蓝图的 SDE 拷贝时间（1 个流程） */
  copySeconds: number;
  /** T1 产物的制造材料（ME0、1 流程），算发明 / 拷贝的 EIV */
  t1Materials: BaseMaterial[];
  /** 加密技能 + 两个科学技能的 typeID */
  skills: { encryption?: number; sciences: number[] };
}

/** 生产某个物品的一种办法（制造或反应） */
export interface Recipe {
  kind: 'manufacturing' | 'reaction';
  blueprintTypeID: number;
  productTypeID: number;
  /** 每流程产量 */
  outputQuantity: number;
  baseTimeSeconds: number;
  /** 每流程基础材料（ME0） */
  materials: BaseMaterial[];
  /** SDE maxProductionLimit */
  maxProductionLimit: number;
  /** 制造：用来判断哪些工程改装件对它生效 */
  rigProduct?: RigProduct;
  /** 反应：配方类型（决定哪些反应改装件生效） */
  reactionKind?: ReactionKind;
  /** T2：能发明它的 T1 蓝图（取 typeID 最小的一张） */
  invention?: InventionSource;
}

/** 产物 typeID → 配方 */
export type RecipeBook = Map<number, Recipe>;

/** 买 / 造之外，叶子原料也可以标成「自产」（采矿、PI、精炼、采集），按手填单位成本和产量计 */
export interface SelfSource {
  /** 每个的成本（ISK），默认 0 */
  unitCost: number;
  /** 每小时产量（个），0 = 不计时间 */
  perHour: number;
}

export type Warning =
  | { kind: 'cycle'; typeID: number }
  | { kind: 'depth'; typeID: number }
  | { kind: 'missingPrice'; typeID: number }
  | { kind: 'noRecipe'; typeID: number }
  | { kind: 'reactionBlocked'; typeID: number }
  | { kind: 'iterations'; limit: number }
  | { kind: 'unknownSkill'; typeID: number }
  | { kind: 'zeroProbability'; typeID: number };
