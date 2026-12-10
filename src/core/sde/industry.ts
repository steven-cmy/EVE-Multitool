import { useSdeStore } from '@/core/sde/SdeStore';
import { pickLocale } from './locale';
import type {
  BlueprintActivity,
  SdeBlueprint,
  SdeBlueprintActivity,
  SdeSystemSearchIndex,
  SdeSystemSearchRow,
} from './types';

/**
 * 工业计算器用的 SDE 查询。
 *
 * 蓝图整表（gzip 约 180KB）只在第一次建反向索引时下载；之后再查都是内存操作。
 */

const client = () => useSdeStore().client;

export interface BlueprintRef {
  blueprintTypeID: number;
  activity: BlueprintActivity;
}

const productMaps = new WeakMap<object, Promise<Map<string, BlueprintRef[]>>>();

const productKey = (activity: BlueprintActivity, typeID: number) => `${activity}:${typeID}`;

const loadProductMap = (): Promise<Map<string, BlueprintRef[]>> => {
  const instance = client();
  const existing = productMaps.get(instance);
  if (existing) {
    return existing;
  }

  const promise = instance.getTable('blueprints').then((rows) => {
    const map = new Map<string, BlueprintRef[]>();

    for (const blueprint of rows as SdeBlueprint[]) {
      const activities = blueprint.activities ?? {};
      for (const [activity, data] of Object.entries(activities) as [
        BlueprintActivity,
        SdeBlueprintActivity,
      ][]) {
        for (const product of data.products ?? []) {
          const key = productKey(activity, product.typeID);
          const list = map.get(key) ?? [];
          if (!list.some((entry) => entry.blueprintTypeID === blueprint.blueprintTypeID)) {
            list.push({ blueprintTypeID: blueprint.blueprintTypeID, activity });
            list.sort((a, b) => a.blueprintTypeID - b.blueprintTypeID);
          }
          map.set(key, list);
        }
      }
    }

    return map;
  });

  productMaps.set(instance, promise);
  return promise;
};

/** 蓝图整表（客户端已做内存去重，和产物反向索引共用同一次下载） */
export const getBlueprintTable = (): Promise<SdeBlueprint[]> => client().getTable('blueprints');

/** 产物 → 能生产它的蓝图（同一产物可能有原版和派系版），按 blueprintTypeID 升序 */
export async function getBlueprintByProduct(
  typeID: number,
  activity: BlueprintActivity,
): Promise<BlueprintRef[]> {
  const map = await loadProductMap();
  return (map.get(productKey(activity, typeID)) ?? []).map((entry) => ({ ...entry }));
}

export const getBlueprint = (id: number): Promise<SdeBlueprint | undefined> =>
  client().getRecord('blueprints', id);

// ---- 星系搜索（public/sde/systems-search.json） ----

let systemsIndex: Promise<SdeSystemSearchIndex> | null = null;

export const loadSystemsIndex = (): Promise<SdeSystemSearchIndex> => {
  if (!systemsIndex) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/systems-search.json`;
    systemsIndex = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE systems index missing, run npm run sde:index');
        }
        return response.json() as Promise<SdeSystemSearchIndex>;
      })
      .catch((error) => {
        systemsIndex = null;
        throw error;
      });
  }
  return systemsIndex;
};

/** 当前语言的星系名，缺失时回退到英文 */
export const systemRowName = (row: SdeSystemSearchRow, lang: string): string =>
  pickLocale({ ...row[5], en: row[1], zh: row[2] || row[1] }, lang);

/** 按星系 ID 取搜索索引里的一行 */
export async function getSystemRow(id: number): Promise<SdeSystemSearchRow | undefined> {
  const index = await loadSystemsIndex();
  return index.systems.find((row) => row[0] === id);
}

const normalizeSystemQuery = (query: string) => query.replace(/\u3000/g, ' ').trim().toLowerCase();

/** 按 任一语言的名称 / 星系 ID 搜索，前缀优先，再按名称长度和 ID 排序 */
export async function searchSystems(query: string, limit = 20): Promise<SdeSystemSearchRow[]> {
  const normalized = normalizeSystemQuery(query);
  if (!normalized) {
    return [];
  }

  const index = await loadSystemsIndex();
  const numeric = /^\d+$/.test(normalized) ? Number(normalized) : undefined;

  const matches: { row: SdeSystemSearchRow; rank: number; length: number }[] = [];

  for (const row of index.systems) {
    if (numeric !== undefined && row[0] === numeric) {
      matches.push({ row, rank: 0, length: 0 });
      continue;
    }
    const names = [row[1], row[2], ...Object.values(row[5] ?? {})]
      .map((name) => name.toLowerCase())
      .filter(Boolean);
    if (names.some((name) => name === normalized)) {
      matches.push({ row, rank: 1, length: 0 });
    } else if (names.some((name) => name.startsWith(normalized))) {
      matches.push({ row, rank: 2, length: Math.min(...names.filter((n) => n.startsWith(normalized)).map((n) => n.length)) });
    } else if (names.some((name) => name.includes(normalized))) {
      matches.push({ row, rank: 3, length: Math.min(...names.filter((n) => n.includes(normalized)).map((n) => n.length)) });
    }
  }

  matches.sort((a, b) => a.rank - b.rank || a.length - b.length || a.row[0] - b.row[0]);
  return matches.slice(0, Math.max(1, Math.floor(limit))).map((match) => match.row);
}

// ---- 建筑 / 改装件 / 技能加成（全部从 SDE 的属性读取，不写死数值） ----

const getAttributeMap = async (typeID: number): Promise<Map<number, number>> => {
  const dogma = await client().getRecord('typeDogma', typeID);
  return new Map((dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]));
};

export interface EngineeringBonuses {
  /** 材料系数（2600），NPC 站为 1 */
  material: number;
  /** 费用系数（2601），NPC 站为 1 */
  cost: number;
  /** 时间系数（2602），NPC 站为 1 */
  time: number;
}

const ATTRIBUTE_STR_ENG_MAT_BONUS = 2600;
const ATTRIBUTE_STR_ENG_COST_BONUS = 2601;
const ATTRIBUTE_STR_ENG_TIME_BONUS = 2602;

export async function getEngineeringBonuses(structureTypeID: number): Promise<EngineeringBonuses> {
  const values = await getAttributeMap(structureTypeID);
  return {
    material: values.get(ATTRIBUTE_STR_ENG_MAT_BONUS) ?? 1,
    cost: values.get(ATTRIBUTE_STR_ENG_COST_BONUS) ?? 1,
    time: values.get(ATTRIBUTE_STR_ENG_TIME_BONUS) ?? 1,
  };
}

export interface RigBonuses {
  /** 材料加成百分比（2594，负数），例如 -2 表示 -2% */
  materialPercent: number;
  timePercent: number;
  costPercent: number;
  /** 安全等级系数（2355 / 2356 / 2357），无该属性时为 1 */
  hiSec: number;
  lowSec: number;
  nullSec: number;
}

export async function getRigBonuses(rigTypeID: number): Promise<RigBonuses> {
  const values = await getAttributeMap(rigTypeID);
  return {
    materialPercent: values.get(2594) ?? 0,
    timePercent: values.get(2593) ?? 0,
    costPercent: values.get(2595) ?? 0,
    hiSec: values.get(2355) ?? 1,
    lowSec: values.get(2356) ?? 1,
    nullSec: values.get(2357) ?? 1,
  };
}

/** 某个技能对工业属性的每级加成（例如 Industry 440 = -4 表示每级 -4%） */
export async function getSkillBonus(skillTypeID: number, attributeID: number): Promise<number> {
  const values = await getAttributeMap(skillTypeID);
  return values.get(attributeID) ?? 0;
}

// ---- 反应：建筑 / 改装件 / 技能（反应用独立的属性，不与制造共用 2593 / 2594 / 2600～2602） ----

export interface ReactionRigAttributes {
  /** 时间加成 %（2713，负数；材料类改装件没有这个属性时为 0） */
  timePercent: number;
  /** 材料加成 %（2714，负数；时间类改装件为 0） */
  materialPercent: number;
  /** 低安放大倍数（2356） */
  lowSec: number;
  /** 零安放大倍数（2357）；反应改装件没有高安属性，也不能装在高安 */
  nullSec: number;
}

export async function getReactionRigBonuses(rigTypeID: number): Promise<ReactionRigAttributes> {
  const values = await getAttributeMap(rigTypeID);
  return {
    timePercent: values.get(2713) ?? 0,
    materialPercent: values.get(2714) ?? 0,
    lowSec: values.get(2356) ?? 1,
    nullSec: values.get(2357) ?? 1,
  };
}

/** 反应建筑的时间系数（2721，Tatara 0.75；Athanor 没有这个属性，为 1） */
export async function getReactionStructureTime(structureTypeID: number): Promise<number> {
  const values = await getAttributeMap(structureTypeID);
  return values.get(2721) ?? 1;
}

// ---- 制造改装件：尺寸 / 校准（见 tools/industry/rigs.ts） ----

export interface RigFitInfo {
  /** 改装件尺寸（1547）：2 = M，3 = L，4 = XL；建筑只能装同尺寸 */
  size: number;
  /** 改装件校准值（1153） */
  calibration: number;
}

export async function getRigFitInfo(rigTypeID: number): Promise<RigFitInfo> {
  const values = await getAttributeMap(rigTypeID);
  return { size: values.get(1547) ?? 0, calibration: values.get(1153) ?? 0 };
}

export interface StructureRigSlots {
  /** 建筑可装的改装件尺寸（1547） */
  size: number;
  /** 校准上限（1132） */
  calibration: number;
}

export async function getStructureRigSlots(structureTypeID: number): Promise<StructureRigSlots> {
  const values = await getAttributeMap(structureTypeID);
  return { size: values.get(1547) ?? 0, calibration: values.get(1132) ?? 0 };
}
