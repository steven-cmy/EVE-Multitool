import { useSdeStore } from '@/core/sde/SdeStore';
import type {
  SdeCategory,
  SdeDogmaAttribute,
  SdeDogmaAttributeCategory,
  SdeDogmaEffect,
  SdeDogmaUnit,
  SdeGroup,
  SdeGroupTypesIndex,
  SdeMarketGroup,
  SdeTypeList,
  SdePlanetSchematic,
  SdeRegion,
  SdeSolarSystem,
  SdeTable,
  SdeTableMap,
  SdeType,
  SdeTypeBonus,
  SdeTypeDogma,
  SdeTypeMaterial,
} from './types';

/** 市场分组向上找根的层数上限，防止数据成环导致死循环 */
const MAX_MARKET_GROUP_DEPTH = 20;

const client = () => useSdeStore().client;

// 按客户端实例缓存整表派生出的 Map（release 变化会换新实例，缓存自然失效）
interface ClientMemo {
  marketGroups?: Promise<Map<number, SdeMarketGroup>>;
  dogmaAttributes?: Promise<Map<number, SdeDogmaAttribute>>;
  dogmaUnits?: Promise<Map<number, SdeDogmaUnit>>;
  dogmaCategories?: Promise<Map<number, SdeDogmaAttributeCategory>>;
}

const memos = new WeakMap<object, ClientMemo>();

const memo = () => {
  const instance = client();
  let current = memos.get(instance);
  if (!current) {
    current = {};
    memos.set(instance, current);
  }
  return current;
};

/** 任意一张表的单条记录；SDE 里没有时为 undefined */
export const getSdeRecord = <T extends SdeTable>(table: T, id: number): Promise<SdeTableMap[T] | undefined> =>
  client().getRecord(table, id);

export const getType = (id: number): Promise<SdeType | undefined> => client().getRecord('types', id);

export const getGroup = (id: number): Promise<SdeGroup | undefined> =>
  client().getRecord('groups', id);

export const getCategory = (id: number): Promise<SdeCategory | undefined> =>
  client().getRecord('categories', id);

export const getMarketGroup = (id: number): Promise<SdeMarketGroup | undefined> =>
  client().getRecord('marketGroups', id);

export const getTypeDogma = (id: number): Promise<SdeTypeDogma | undefined> =>
  client().getRecord('typeDogma', id);

/** effect 定义（按记录请求，用于增效剂副作用名称） */
export const getDogmaEffect = (id: number): Promise<SdeDogmaEffect | undefined> =>
  client().getRecord('dogmaEffects', id);

export const getTypeBonus = (id: number): Promise<SdeTypeBonus | undefined> =>
  client().getRecord('typeBonus', id);

export const getTypeList = (id: number): Promise<SdeTypeList | undefined> =>
  client().getRecord('typeLists', id);

export const getTypeMaterials = (id: number): Promise<SdeTypeMaterial | undefined> =>
  client().getRecord('typeMaterials', id);

/** 全部物品的精炼产出（gzip 约 130 KB），反查“由什么精炼得到”用 */
export const listTypeMaterials = (): Promise<SdeTypeMaterial[]> => client().getTable('typeMaterials');

let compressibleMap: Promise<Map<number, number>> | null = null;

/** 原矿 typeID → 压缩矿 typeID */
export const getCompressedTypeMap = (): Promise<Map<number, number>> => {
  if (!compressibleMap) {
    compressibleMap = client()
      .getTable('compressibleTypes')
      .then((rows) => new Map(rows.map((row) => [row.typeID, row.compressedTypeID])))
      .catch((error) => {
        compressibleMap = null;
        throw error;
      });
  }
  return compressibleMap;
};

/** 技能属性 ↔ 等级属性（SDE 里是成对出现的） */
const SKILL_PAIRS: [number, number][] = [
  [182, 277],
  [183, 278],
  [184, 279],
  [1285, 1286],
  [1289, 1287],
  [1290, 1288],
];

export interface RequiredSkill {
  skillID: number;
  level: number;
}

/** 只取直接技能需求，不递归前置技能 */
export function getRequiredSkills(dogma: SdeTypeDogma | undefined): RequiredSkill[] {
  if (!dogma) {
    return [];
  }
  const values = new Map(dogma.dogmaAttributes.map((entry) => [entry.attributeID, entry.value]));
  const skills: RequiredSkill[] = [];

  for (const [skillAttribute, levelAttribute] of SKILL_PAIRS) {
    const skillID = values.get(skillAttribute);
    const level = values.get(levelAttribute);
    if (skillID !== undefined && level !== undefined) {
      skills.push({ skillID, level });
    }
  }

  return skills;
}

export async function listCategories(): Promise<SdeCategory[]> {
  const rows = await client().getTable('categories');
  return [...rows].sort((a, b) => a.categoryID - b.categoryID);
}

export async function listGroupsByCategory(categoryID: number): Promise<SdeGroup[]> {
  const rows = await client().getTable('groups');
  return rows.filter((group) => group.categoryID === categoryID).sort((a, b) => a.groupID - b.groupID);
}

/** 全部星域（114 条）；排序交给调用方 */
export async function listRegions(): Promise<SdeRegion[]> {
  const rows = await client().getTable('mapRegions');
  return [...rows].sort((a, b) => a.regionID - b.regionID);
}

export const getSolarSystem = (id: number): Promise<SdeSolarSystem | undefined> =>
  client().getRecord('mapSolarSystems', id);

export const getMarketGroupMap = (): Promise<Map<number, SdeMarketGroup>> => {
  const current = memo();
  current.marketGroups ??= client()
    .getTable('marketGroups')
    .then((rows) => new Map(rows.map((row) => [row.marketGroupID, row])));
  return current.marketGroups;
};

/** 从根到当前分组的路径；数据成环时依靠 visited + 层数上限停下 */
export async function getMarketGroupPath(marketGroupID: number): Promise<SdeMarketGroup[]> {
  const map = await getMarketGroupMap();
  const path: SdeMarketGroup[] = [];
  const visited = new Set<number>();
  let current = map.get(marketGroupID);
  let depth = 0;

  while (current && depth < MAX_MARKET_GROUP_DEPTH && !visited.has(current.marketGroupID)) {
    visited.add(current.marketGroupID);
    path.unshift(current);
    current = current.parentGroupID === undefined ? undefined : map.get(current.parentGroupID);
    depth++;
  }

  return path;
}

/** 某个市场分组的直接子分组；parentID 为 null 时返回根分组。排序交给组件（语言会变化） */
export async function listMarketGroupChildren(parentID: number | null): Promise<SdeMarketGroup[]> {
  const map = await getMarketGroupMap();
  const rows = [...map.values()];
  return parentID === null
    ? rows.filter((row) => row.parentGroupID === undefined)
    : rows.filter((row) => row.parentGroupID === parentID);
}

export const getDogmaAttributes = (): Promise<Map<number, SdeDogmaAttribute>> => {
  const current = memo();
  current.dogmaAttributes ??= client()
    .getTable('dogmaAttributes')
    .then((rows) => new Map(rows.map((row) => [row.attributeID, row])));
  return current.dogmaAttributes;
};

export const getDogmaUnits = (): Promise<Map<number, SdeDogmaUnit>> => {
  const current = memo();
  current.dogmaUnits ??= client()
    .getTable('dogmaUnits')
    .then((rows) => new Map(rows.map((row) => [row.unitID, row])));
  return current.dogmaUnits;
};

export const getDogmaAttributeCategories = (): Promise<Map<number, SdeDogmaAttributeCategory>> => {
  const current = memo();
  current.dogmaCategories ??= client()
    .getTable('dogmaAttributeCategories')
    .then((rows) => new Map(rows.map((row) => [row.categoryID, row])));
  return current.dogmaCategories;
};

// public/sde/index.json 只加载一次
let groupTypesIndex: Promise<SdeGroupTypesIndex> | null = null;
let releaseMismatchWarned = false;

const loadGroupTypesIndex = () => {
  if (!groupTypesIndex) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/index.json`;
    groupTypesIndex = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE index missing, run npm run sde:index');
        }
        return response.json() as Promise<SdeGroupTypesIndex>;
      })
      .catch((error) => {
        groupTypesIndex = null;
        throw error;
      });
  }
  return groupTypesIndex;
};

/** 分组下的物品 id 列表；数据来自构建时生成的 public/sde/index.json */
export async function listTypeIdsByGroup(
  groupID: number,
  includeUnpublished: boolean,
): Promise<number[]> {
  const index = await loadGroupTypesIndex();
  const store = useSdeStore();

  if (!releaseMismatchWarned && store.release !== 'latest' && index.release !== store.release) {
    releaseMismatchWarned = true;
    console.warn(
      `SDE index release ${index.release} does not match requested release ${store.release}; ` +
        'run npm run sde:index to regenerate.',
    );
  }

  const entry = index.groupTypes[String(groupID)];
  if (!entry) {
    return [];
  }
  if (includeUnpublished) {
    return [...entry.published, ...entry.unpublished].sort((a, b) => a - b);
  }
  return [...entry.published];
}

/** 全部物品组（浏览树用）；排序交给调用方 */
export async function listAllGroups(): Promise<SdeGroup[]> {
  return [...(await client().getTable('groups'))];
}

/** 行星工厂配方整表（68 条，约 30 KB） */
export const getPlanetSchematics = (): Promise<SdePlanetSchematic[]> =>
  client().getTable('planetSchematics');
