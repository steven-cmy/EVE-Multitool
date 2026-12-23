import { db, type CharDataKind } from '../db/db';
import { esiAuthedGet, esiAuthedPages, isEsiRequestError } from './authed';
import {
  SCOPE_ASSETS,
  SCOPE_BLUEPRINTS,
  SCOPE_JOBS,
  SCOPE_PLANETS,
  SCOPE_SKILLS,
} from './scopes';
import type { EsiGet } from './types';
import type { EsiPlanetDetail, EsiPlanetSummary, PlanetsData } from '@/core/esi/planets';

/**
 * 角色数据读取（只读）：技能、蓝图、资产、工业任务。
 * 全部落 IndexedDB（`CharData` 表，每个角色每种数据一行），手动刷新，不轮询；
 * 两次刷新之间有最小间隔（ESI 本身也按 Expires 缓存，这里再加一层，避免用户连点）。
 * 页面和工具只从这里和 `useCharacterStore` 取数据，不直接请求。
 */

export type EsiSkills = EsiGet<'/characters/{character_id}/skills'>;
export type EsiSkillRow = EsiSkills['skills'][number];

/** `quantity`：-1 原版；-2 拷贝；>0 是未打开过的原版堆叠数（见规范的字段说明） */
export type EsiBlueprintRow = EsiGet<'/characters/{character_id}/blueprints'>[number];

export type EsiAssetRow = EsiGet<'/characters/{character_id}/assets'>[number];

export type EsiJobRow = EsiGet<'/characters/{character_id}/industry/jobs'>[number];

export interface CharacterDataMap {
  skills: EsiSkills;
  blueprints: EsiBlueprintRow[];
  assets: EsiAssetRow[];
  jobs: EsiJobRow[];
  planets: PlanetsData;
}

/** 每种数据需要的 scope */
export const KIND_SCOPE: Record<CharDataKind, string> = {
  skills: SCOPE_SKILLS,
  blueprints: SCOPE_BLUEPRINTS,
  assets: SCOPE_ASSETS,
  jobs: SCOPE_JOBS,
  planets: SCOPE_PLANETS,
};

const MINUTE = 60_000;
/** 两次成功读取之间的最小间隔 */
export const MIN_REFRESH_MS: Record<CharDataKind, number> = {
  skills: 5 * MINUTE,
  blueprints: 5 * MINUTE,
  jobs: 5 * MINUTE,
  assets: 10 * MINUTE,
  // ESI 殖民地接口缓存 10 分钟
  planets: 10 * MINUTE,
};

/** 距离下次允许刷新还剩多少毫秒；0 表示现在可以刷新 */
export const refreshWaitMs = (kind: CharDataKind, updatedAt: number | undefined, now = Date.now()) =>
  updatedAt === undefined ? 0 : Math.max(0, updatedAt + MIN_REFRESH_MS[kind] - now);

/** 装备槽、植入体、技能等不是“库存”的位置标志，导入资产时丢掉 */
const NOT_STOCK_FLAG =
  /^(HiSlot|MedSlot|LoSlot|RigSlot|SubSystemSlot|ServiceSlot|DroneBay|FighterBay|FighterTube|Implant|Skill|Booster|Wardrobe|AutoFit|Reward|Affiliations|Module|Pilot|ShipHangar)/;

export interface AssetFilter {
  /** 只保留这些位置里（含其中容器内）的资产；不传表示不限位置 */
  locationIds?: readonly number[];
}

/**
 * 资产数据量很大，只留对库存抵扣有用的：去掉装备槽/植入体等条目，
 * 可再按位置过滤（连同放在这些位置的容器里的物品一起保留）。
 */
export const filterAssets = (rows: readonly EsiAssetRow[], filter: AssetFilter = {}): EsiAssetRow[] => {
  const stock = rows.filter((row) => !NOT_STOCK_FLAG.test(row.location_flag));
  const wanted = filter.locationIds;
  if (!wanted || wanted.length === 0) {
    return stock;
  }
  const byParent = new Map<number, EsiAssetRow[]>();
  for (const row of stock) {
    const list = byParent.get(row.location_id);
    if (list) list.push(row);
    else byParent.set(row.location_id, [row]);
  }
  const kept = new Map<number, EsiAssetRow>();
  const queue = [...wanted];
  while (queue.length > 0) {
    const location = queue.pop()!;
    for (const row of byParent.get(location) ?? []) {
      if (!kept.has(row.item_id)) {
        kept.set(row.item_id, row);
        queue.push(row.item_id);
      }
    }
  }
  return [...kept.values()];
};

export interface StoredCharacterData<K extends CharDataKind = CharDataKind> {
  updatedAt: number;
  data: CharacterDataMap[K];
}

export const loadCharacterData = async <K extends CharDataKind>(
  characterId: number,
  kind: K,
): Promise<StoredCharacterData<K> | undefined> => {
  const row = await db.CharData.get([characterId, kind]);
  return row ? { updatedAt: row.updatedAt, data: row.data as CharacterDataMap[K] } : undefined;
};

export const saveCharacterData = async <K extends CharDataKind>(
  characterId: number,
  kind: K,
  data: CharacterDataMap[K],
  updatedAt = Date.now(),
) => {
  await db.CharData.put({ characterId, kind, updatedAt, data });
  return { updatedAt, data } as StoredCharacterData<K>;
};

/** 从 ESI 读取并落库；缺 scope、限流、未登录等都以 `EsiRequestError` 抛出 */
export async function importCharacterData<K extends CharDataKind>(
  characterId: number,
  kind: K,
  options: { assets?: AssetFilter } = {},
): Promise<StoredCharacterData<K>> {
  const request = { characterId, scope: KIND_SCOPE[kind] };
  const base = `/characters/${characterId}`;
  let data: CharacterDataMap[CharDataKind] | undefined;
  switch (kind) {
    case 'skills':
      data = (await esiAuthedGet<EsiSkills>(`${base}/skills/`, request)).data;
      break;
    case 'blueprints':
      data = await esiAuthedPages<EsiBlueprintRow>(`${base}/blueprints/`, request, (row) => row.item_id);
      break;
    case 'assets':
      data = filterAssets(
        await esiAuthedPages<EsiAssetRow>(`${base}/assets/`, request, (row) => row.item_id),
        options.assets,
      );
      break;
    case 'jobs':
      data = (
        await esiAuthedGet<EsiJobRow[]>(`${base}/industry/jobs/`, {
          ...request,
          params: { include_completed: 'true' },
        })
      ).data;
      break;
    case 'planets': {
      // 先读殖民地列表，再逐个读详情（并发由请求层限制）；单个星球 404 说明刚被放弃，跳过
      const planets = (await esiAuthedGet<EsiPlanetSummary[]>(`${base}/planets/`, request)).data;
      const details: Record<number, EsiPlanetDetail> = {};
      await Promise.all(
        planets.map(async (planet) => {
          try {
            details[planet.planet_id] = (
              await esiAuthedGet<EsiPlanetDetail>(`${base}/planets/${planet.planet_id}/`, request)
            ).data;
          } catch (error) {
            if (!(isEsiRequestError(error) && error.kind === 'notFound')) throw error;
          }
        }),
      );
      data = { planets, details };
      break;
    }
  }
  return saveCharacterData(characterId, kind, data as unknown as CharacterDataMap[K]);
}

/** 换算等级只用得到的字段 */
export type SkillLevelRow = Pick<EsiSkillRow, 'skill_id' | 'active_skill_level'>;

/** ESI 技能行 → `{ typeID: 等级 }`（等级 0 不写入） */
export function esiSkillRowsToLevels(rows: readonly SkillLevelRow[]): Record<number, number> {
  return Object.fromEntries(
    rows.filter((row) => row.active_skill_level > 0).map((row) => [row.skill_id, row.active_skill_level]),
  );
}

export const skillLevels = (skills: { skills: readonly SkillLevelRow[] }): Record<number, number> =>
  esiSkillRowsToLevels(skills.skills);
