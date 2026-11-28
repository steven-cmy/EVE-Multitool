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

export interface SdeDogmaAttribute {
  attributeID: number;
  name: string;
  attributeCategoryID?: number;
  displayName?: Localized;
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
}

/** 实测 npcStations 没有名称字段 */
export interface SdeNpcStation {
  stationID: number;
  solarSystemID: number;
  ownerID?: number;
  operationID?: number;
  typeID?: number;
  reprocessingEfficiency?: number;
  reprocessingStationsTake?: number;
}

export interface SdeTableMap {
  types: SdeType;
  groups: SdeGroup;
  categories: SdeCategory;
  marketGroups: SdeMarketGroup;
  typeDogma: SdeTypeDogma;
  dogmaAttributes: SdeDogmaAttribute;
  dogmaAttributeCategories: SdeDogmaAttributeCategory;
  dogmaUnits: SdeDogmaUnit;
  mapRegions: SdeRegion;
  mapSolarSystems: SdeSolarSystem;
  npcStations: SdeNpcStation;
}

export type SdeTable = keyof SdeTableMap;

/** public/sde/index.json 的结构，由 scripts/build-sde-index.mjs 生成（T5） */
export interface SdeGroupTypesIndex {
  release: string;
  buildNumber: number;
  generatedAt: string;
  groupTypes: Record<string, { published: number[]; unpublished: number[] }>;
}

/** [typeID, en, zh, groupID, marketGroupID(0 表示没有)] */
export type SdeSearchRow = [number, string, string, number, number];

/** public/sde/types-search.json 的结构，由 scripts/build-sde-index.mjs 生成（F1） */
export interface SdeSearchIndex {
  release: string;
  generatedAt: string;
  types: SdeSearchRow[];
}
