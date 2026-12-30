export type SdeLang = 'de' | 'en' | 'es' | 'fr' | 'ja' | 'ko' | 'ru' | 'zh';

export type Localized = Partial<Record<SdeLang, string>>;

export interface SdeType {
  typeID: number;
  groupID: number;
  marketGroupID?: number;
  metaGroupID?: number;
  name: Localized;
  description?: Localized;
  published: boolean;
  volume?: number;
  packagedVolume?: number;
  mass?: number;
  capacity?: number;
  portionSize?: number;
  basePrice?: number;
  iconID?: number;
  graphicID?: number;
  raceID?: number;
  /** 模型的半径（米） */
  radius?: number;
}

export interface SdeGroup {
  groupID: number;
  categoryID: number;
  name: Localized;
  published: boolean;
  iconID?: number;
}

export interface SdeCategory {
  categoryID: number;
  name: Localized;
  published: boolean;
  iconID?: number;
}

export interface SdeMarketGroup {
  marketGroupID: number;
  parentGroupID?: number;
  name: Localized;
  description?: Localized;
  hasTypes: boolean;
  iconID?: number;
}

export interface SdeTypeDogma {
  typeID: number;
  dogmaAttributes: { attributeID: number; value: number }[];
  dogmaEffects: { effectID: number; isDefault: boolean }[];
}

export interface SdeDogmaEffect {
  effectID: number;
  name?: string;
  effectCategoryID?: number;
  isOffensive?: boolean;
  published?: boolean;
  displayName?: Localized;
  /** 增效剂副作用才有：出现几率所在的属性 */
  fittingUsageChanceAttributeID?: number;
  /** 这个效果修改哪些属性：modifyingAttributeID 是物品自己的属性（加成值） */
  modifierInfo?: {
    domain?: string;
    func?: string;
    modifiedAttributeID?: number;
    modifyingAttributeID?: number;
    operation?: number;
  }[];
}

export interface SdeDogmaAttribute {
  attributeID: number;
  name: string;
  attributeCategoryID?: number;
  displayName?: Localized;
  iconID?: number;
  unitID?: number;
  published: boolean;
  highIsGood?: boolean;
  defaultValue?: number;
}

/** 实测：name / description 是普通字符串，不是多语言对象 */
export interface SdeDogmaAttributeCategory {
  categoryID: number;
  name: string;
  description?: string;
}

export interface SdeDogmaUnit {
  unitID: number;
  name: string;
  displayName?: Localized;
  description?: Localized;
}

export interface SdeRegion {
  regionID: number;
  name: Localized;
  description?: Localized;
  constellationIDs?: number[];
  factionID?: number;
  nebulaID?: number;
  wormholeClassID?: number;
}

export interface SdeSolarSystem {
  solarSystemID: number;
  name: Localized;
  regionID: number;
  constellationID?: number;
  securityStatus?: number;
  securityClass?: string;
  /** 星系半径，单位米 */
  radius?: number;
  /** 恒星光度，以太阳为 1 */
  luminosity?: number;
  /** 不能锚定的建筑类别（席拉、破碎洞、漂流者洞带 [65]） */
  disallowedAnchorCategories?: number[];
  /** 深渊空间没有恒星 */
  starID?: number;
  planetIDs?: number[];
  stargateIDs?: number[];
}

/** 相对恒星的坐标，单位米 */
export interface SdePosition {
  x: number;
  y: number;
  z: number;
}

/**
 * 天体的物理数据。`orbitRadius`、`eccentricity` 和实际位置对不上，轨道要用坐标算：
 * https://developers.eveonline.com/docs/guides/map-data/#orbit-paths
 */
export interface SdeCelestialStatistics {
  density?: number;
  escapeVelocity?: number;
  locked?: boolean;
  orbitPeriod?: number;
  pressure?: number;
  rotationRate?: number;
  surfaceGravity?: number;
  temperature?: number;
}

/** 行星；只有少数带专名（`uniqueName`） */
/** 行星、卫星长什么样，都是 graphicID */
export interface SdeCelestialLook {
  /** 配方 */
  shaderPreset?: number;
  /** 地形花纹，两张叠起来用 */
  heightMap1?: number;
  heightMap2?: number;
  /** 有人居住，夜里有灯光 */
  population?: boolean;
}
export interface SdePlanet {
  planetID: number;
  solarSystemID: number;
  /** 第几颗行星 */
  celestialIndex: number;
  uniqueName?: Localized;
  typeID: number;
  position: SdePosition;
  radius?: number;
  moonIDs?: number[];
  asteroidBeltIDs?: number[];
  npcStationIDs?: number[];
  statistics?: SdeCelestialStatistics;
  attributes?: SdeCelestialLook;
}

export interface SdeStar {
  starID: number;
  solarSystemID: number;
  typeID: number;
  radius: number;
  /** age 单位秒，luminosity 以太阳为 1，temperature 单位 K */
  statistics?: { age?: number; luminosity?: number; spectralClass?: string; temperature?: number };
}

/** 虫洞星系里带来星系效应的第二颗恒星 */
export interface SdeSecondarySun {
  sunID: number;
  solarSystemID: number;
  typeID: number;
  effectBeaconTypeID?: number;
  position: SdePosition;
}

/** 卫星和小行星带：`orbitID` 是所属行星，`orbitIndex` 是在这颗行星下的序号 */
export interface SdeOrbitBody {
  solarSystemID: number;
  orbitID: number;
  orbitIndex: number;
  uniqueName?: Localized;
  typeID: number;
  position: SdePosition;
  radius?: number;
  npcStationIDs?: number[];
  statistics?: SdeCelestialStatistics;
  attributes?: SdeCelestialLook;
}

export interface SdeStargate {
  stargateID: number;
  solarSystemID: number;
  destination: { solarSystemID: number; stargateID: number };
  typeID: number;
  position: SdePosition;
}

/** npcStations 没有名称字段，名称按 CCP 的规则拼（见 `celestials.ts` 开头的链接） */
export interface SdeNpcStation {
  stationID: number;
  solarSystemID: number;
  ownerID?: number;
  operationID?: number;
  typeID?: number;
  reprocessingEfficiency?: number;
  reprocessingStationsTake?: number;
  /** 所在的行星或卫星；扎尔扎克的空间站是恒星 */
  orbitID: number;
  position: SdePosition;
  /** 名称里要不要带业务名 */
  useOperationName?: boolean;
}

export interface SdeNpcCorporation {
  corporationID: number;
  name: Localized;
  factionID?: number;
}

export interface SdeStationOperation {
  operationID: number;
  operationName: Localized;
  services?: number[];
}

export interface SdeStationService {
  serviceID: number;
  serviceName: Localized;
}

/** typeBonus 记录（按记录请求，不进整表白名单） */
export interface SdeBonusEntry {
  bonus?: number;
  bonusText?: Localized;
  importance?: number;
  unitID?: number;
}

export interface SdeTypeBonusGroup {
  typeID: number;
  bonuses?: SdeBonusEntry[];
}

export interface SdeTypeBonus {
  typeID: number;
  types?: SdeTypeBonusGroup[];
  roleBonuses?: SdeBonusEntry[];
  miscBonuses?: SdeBonusEntry[];
  /** 可能还有其它数组键，遇到时显示原始文本并 warn */
  [key: string]: unknown;
}

/** typeMaterials 记录：一份 portionSize 的原矿产出 */
export interface SdeTypeMaterial {
  typeID: number;
  materials: { materialTypeID: number; quantity: number }[];
  /** 精炼时随机得到其中一种，数量在范围内随机（棱柱石、粗糙矿物） */
  randomizedMaterials?: { materialTypeID: number; quantityMin: number; quantityMax: number }[];
}

/** compressibleTypes 记录 */
export interface SdeCompressibleType {
  typeID: number;
  compressedTypeID: number;
}

/** 蓝图活动键 */
export type BlueprintActivity =
  'copying' | 'invention' | 'manufacturing' | 'research_material' | 'research_time' | 'reaction';

export interface SdeBlueprintMaterial {
  typeID: number;
  quantity: number;
}

export interface SdeBlueprintProduct {
  typeID: number;
  quantity: number;
  probability?: number;
}

export interface SdeBlueprintSkill {
  typeID: number;
  level: number;
}

export interface SdeBlueprintActivity {
  time?: number;
  materials?: SdeBlueprintMaterial[];
  products?: SdeBlueprintProduct[];
  skills?: SdeBlueprintSkill[];
}

export interface SdeBlueprint {
  blueprintTypeID: number;
  maxProductionLimit?: number;
  activities: Partial<Record<BlueprintActivity, SdeBlueprintActivity>>;
}

/** [solarSystemID, en, zh, regionID, securityStatus, 其它语言里与 en 不同的名称] */
export type SdeSystemSearchRow = [number, string, string, number, number, Localized?];

export interface SdeSystemSearchIndex {
  release: string;
  generatedAt: string;
  systems: SdeSystemSearchRow[];
}

/** [typeID, categoryID, groupID, metaGroupID, marketGroupID] */
export type SdeFittingRow = [number, number, number, number, number];

/** typeLists 记录：一组物品 id（挖矿晶体靠它声明能对哪些矿石生效，加速门靠它限制舰船） */
export interface SdeTypeList {
  typeListID: number;
  /** 游戏里显示的说明，带 <b> 标签；多数没有 */
  displayDescription?: Localized;
  includedTypeIDs?: number[];
  includedGroupIDs?: number[];
  includedCategoryIDs?: number[];
  excludedTypeIDs?: number[];
  excludedGroupIDs?: number[];
  excludedCategoryIDs?: number[];
}

/** planetSchematics 记录：行星工厂的一条配方（周期以秒计；pins 是能装这条配方的工厂建筑 typeID） */
export interface SdePlanetSchematic {
  schematicID: number;
  cycleTime: number;
  name: Localized;
  pins: number[];
  types: { typeID: number; isInput: boolean; quantity: number }[];
}

/** 画面资源；物品和天体的 graphicID 指向这里 */
export interface SdeGraphic {
  graphicID: number;
  /** 客户端里的文件，`res:/` 开头 */
  graphicFile?: string;
  /** 由船体、势力、种族的配方拼出来的 */
  sofHullName?: string;
  sofFactionName?: string;
  sofRaceName?: string;
}

export interface SdeTableMap {
  graphics: SdeGraphic;
  planetSchematics: SdePlanetSchematic;
  types: SdeType;
  groups: SdeGroup;
  categories: SdeCategory;
  marketGroups: SdeMarketGroup;
  typeDogma: SdeTypeDogma;
  dogmaAttributes: SdeDogmaAttribute;
  dogmaEffects: SdeDogmaEffect;
  dogmaAttributeCategories: SdeDogmaAttributeCategory;
  dogmaUnits: SdeDogmaUnit;
  mapRegions: SdeRegion;
  mapSolarSystems: SdeSolarSystem;
  mapPlanets: SdePlanet;
  mapMoons: SdeOrbitBody;
  mapAsteroidBelts: SdeOrbitBody;
  mapStargates: SdeStargate;
  mapStars: SdeStar;
  mapSecondarySuns: SdeSecondarySun;
  npcStations: SdeNpcStation;
  npcCorporations: SdeNpcCorporation;
  stationOperations: SdeStationOperation;
  stationServices: SdeStationService;
  typeBonus: SdeTypeBonus;
  typeMaterials: SdeTypeMaterial;
  compressibleTypes: SdeCompressibleType;
  blueprints: SdeBlueprint;
  typeLists: SdeTypeList;
}

export type SdeTable = keyof SdeTableMap;

/** public/sde/index.json 的结构，由 scripts/build-sde-index.mjs 生成（T5） */
export interface SdeGroupTypesIndex {
  release: string;
  buildNumber: number;
  generatedAt: string;
  groupTypes: Record<string, { published: number[]; unpublished: number[] }>;
}

/**
 * [typeID, en, zh, groupID, marketGroupID(0 表示没有), 多语言名, volume(缺省 0), metaGroupID(缺省 0)]
 *
 * 构建脚本总是写满 8 列（多语言名没有时写 `{}`）；后三列是后加的，所以类型上仍标成可选，
 * 读的时候要容忍旧索引（浏览器缓存里的旧文件只有 5～6 列）。
 */
export type SdeSearchRow = [
  number,
  string,
  string,
  number,
  number,
  Record<string, string>?,
  number?,
  number?,
  /** 未发布的物品是 true（只有用到未发布物品的搜索会返回） */
  boolean?,
];

/** public/sde/types-search.json 的结构，由 scripts/build-sde-index.mjs 生成（F1） */
export interface SdeSearchIndex {
  release: string;
  generatedAt: string;
  types: SdeSearchRow[];
}
