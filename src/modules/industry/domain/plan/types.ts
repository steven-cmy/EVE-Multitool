/**
 * 共用档案（纯类型，无 Vue 依赖）：设施、角色、价格。
 * 各工业工具和之后的生产计划页共用同一套档案，只有数据与 store，界面在各工具里接入。
 */
import type { MarketLocation } from '@/core/capabilities/prices/source';
import type { PriceMethod } from '@/shared/market/priceMethod';
import type { StructureKind } from '../constants';
import type { ReactionKind } from '@/modules/industry/domain/jobs/reaction/reaction';
import type { BaseMaterial } from '../manufacturing';
import type { ContractSettings } from './contractFees';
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
  /** 手改的技能（只对 ESI 档案用）：叠加在 ESI 技能之上，重新同步 ESI 时保留 */
  overrides?: Record<number, number>;
  preset: SkillPreset;
  /** custom 档案里没列出的技能按这个等级（从全 V / 全 0 预设改出来的档案） */
  base?: 0 | 5;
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
  /** 不写就是市场价；储存价格表里没有的物品仍按上面的市场口径取 */
  source?: 'market' | 'stored';
}

export interface PriceProfile {
  id: string;
  name: string;
  materials: PriceSide;
  products: PriceSide & { salesTax?: number; brokerFee?: number; contract?: ContractSettings };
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

/** 开这个任务需要的技能（SDE 蓝图活动的 skills） */
export interface SkillReq {
  typeID: number;
  level: number;
}

/** 一张 T2 蓝图由哪张 T1 蓝图发明（SDE 发明活动） */
export interface InventionSource {
  /** 来源是 T3 的古文物：每次尝试消耗一个，不是蓝图拷贝；t1BlueprintTypeID 就是这个古文物 */
  relic?: boolean;
  /** 能逆向出同一种蓝图的各种古文物（完整 / 残缺 / 破损），成功率高的在前，包括自己 */
  relics?: InventionSource[];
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
  /** T1 产物的制造材料（ME0、1 流程），算拷贝的 EIV */
  t1Materials: BaseMaterial[];
  /** 发明出的蓝图所造产物的制造材料（ME0、1 流程），算发明 / 逆向工程的 EIV */
  productMaterials: BaseMaterial[];
  /** 加密技能 + 两个科学技能的 typeID */
  skills: { encryption?: number; sciences: number[] };
  /** 开发明 / 拷贝任务需要的技能（SDE 发明 / 拷贝活动） */
  requiredSkills?: SkillReq[];
  copyRequiredSkills?: SkillReq[];
}

/** 生产某个物品的一种办法：制造、反应、在行星上生产；blueprint 是图纸拷贝本身当成品，发明（逆向工程）或拷贝出来就算做完 */
export interface Recipe {
  kind: 'manufacturing' | 'reaction' | 'planetary' | 'blueprint';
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
  /** 开这个制造 / 反应任务需要的技能（SDE） */
  requiredSkills?: SkillReq[];
  /** 制造：拷贝这张蓝图 1 个流程的基础秒数和要的技能；不能拷贝的没有 */
  copySeconds?: number;
  copySkills?: SkillReq[];
  /** 图纸当成品：用这张图纸制造要的材料，只用来算拷贝任务费，不是要准备的东西 */
  copyMaterials?: BaseMaterial[];
  /** 行星开发：每个周期付多少海关税；跟着计划里其他物品的选择变（planetary.ts） */
  feePerRun?: number;
}

/** 产物 typeID → 配方 */
export type RecipeBook = Map<number, Recipe>;

/** 能算自产材料的工具：行星开发、采矿 */
export const SUPPLY_TOOLS = ['pi', 'mining'] as const;
export type SupplyTool = (typeof SUPPLY_TOOLS)[number];

/** 买 / 造之外，叶子原料也可以标成「自产」（采矿、PI、精炼、采集），按手填单位成本和产量计 */
export interface SelfSource {
  /** 每个的成本（ISK） */
  unitCost: number;
  /** 每小时产量（个），0 = 不计时间 */
  perHour: number;
  /** 按现在卖掉能拿到多少算，不用 unitCost 里存的数 */
  market?: boolean;
  /** 用哪个工具算的 */
  via?: SupplyTool;
  /** 每个真正要付的钱，如海关税；没算过时没有 */
  spend?: number;
  /** 行星开发要几颗行星 */
  planets?: number;
}

export type Warning =
  | { kind: 'cycle'; typeID: number }
  | { kind: 'depth'; typeID: number }
  | { kind: 'missingPrice'; typeID: number }
  | { kind: 'noRecipe'; typeID: number }
  | { kind: 'reactionBlocked'; typeID: number }
  | { kind: 'iterations'; limit: number }
  | { kind: 'unknownSkill'; typeID: number }
  | { kind: 'zeroProbability'; typeID: number }
  | { kind: 'bpcShort'; typeID: number; short: number };

// ---------------------------------------------------------------------------
// P2：全链发明与最优推荐
// ---------------------------------------------------------------------------

/** 优化目标：最低成本（可把任务小时折成钱）/ 每个任务小时赚最多 / 最短时间 / 最少资金占用 / 资金回报率最高 */
export type Objective = 'minCost' | 'maxIskPerHour' | 'minTime' | 'minCapital' | 'maxReturn';

/** T2 BPC：买现成的 / 发明 / 交给计划决定 */
export type T2Mode = 'buy' | 'invent' | 'auto';
/** 输入的 T1 BPC：买 / 自己有 BPO 拷贝 / 交给计划决定（auto = 有 BPO 先拷贝，买价更便宜时买） */
export type T1ChoiceMode = 'buy' | 'copy' | 'auto';
/** 解码器：不用 / 自动挑期望成本最低的 / 指定某一种（typeID） */
export type DecryptorChoice = 'none' | 'auto' | number;

/** 某个 T2 产物的发明偏好（按产物 typeID 存） */
export interface InventionPrefs {
  t2: T2Mode;
  t1: T1ChoiceMode;
  decryptor: DecryptorChoice;
  /** 买 T2 BPC 时每张的价格（手填，市场没有 BPC 价） */
  t2Price?: number;
  /** 买 T1 BPC 时每张的价格（手填） */
  t1Price?: number;
  /** T3：用哪种古文物；没有 = 自动选期望成本最低的。t1 为 buy 时按 t1Price 算，否则按市场价 */
  relic?: number;
}

/** 图纸来源：用已有的 / 自己拷贝 / 买拷贝 / 买原版；invent 只用于 T2 和 T3，表示有现成的也另外发明或买拷贝 */
export const BLUEPRINT_WAYS = ['own', 'copy', 'invent', 'buyCopy', 'buyOriginal'] as const;
export type BlueprintWay = (typeof BLUEPRINT_WAYS)[number];

/** 某个组件的图纸来源（按产物 typeID 存）；没有就是用已有的 */
export interface BlueprintPrefs {
  way: BlueprintWay;
  /** 手填的价格：每张 */
  copyPrice?: number;
  originalPrice?: number;
  /** 要买的那种图纸的 ME、TE，和拷贝的流程数 */
  me?: number;
  te?: number;
  runs?: number;
}

export const DEFAULT_INVENTION_PREFS: InventionPrefs = { t2: 'auto', t1: 'auto', decryptor: 'none' };
