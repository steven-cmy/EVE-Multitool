import { ESI_BASE } from './constants';
import { esiAuthedGet, isEsiRequestError } from './authed';
import { esiFetch } from './rateLimit';
import { backendKillNames, backendNames } from '@/core/backend/esiProvider';
import { SCOPE_STRUCTURES } from './scopes';
import type { EsiGet, EsiPost } from './types';

/**
 * 地点名称解析：NPC 空间站走匿名的 `POST /universe/names`（批量），
 * 玩家建筑走 `GET /universe/structures/{id}`（需要登录与 `esi-universe.read_structures.v1`）。
 * ESI 的名称是英文，不随界面语言变化。
 */

/** NPC 空间站 ID 都小于这个值，更大的是玩家建筑 */
export const STRUCTURE_ID_MIN = 1_000_000_000_000;
export const isStructureId = (id: number): boolean => id >= STRUCTURE_ID_MIN;

/** ESI 单次批量名称解析的上限 */
export const NAMES_BATCH = 1000;

const STORAGE_KEY = 'station-names-v1';
/** 本机最多保留多少个站名，超过时丢弃最早的 */
const STORAGE_LIMIT = 3000;

const stationNames = new Map<number, string>();
const failed = new Set<number>();
const inflight = new Map<number, Promise<void>>();
let restored = false;

const restore = (): void => {
  if (restored) return;
  restored = true;
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    for (const [id, name] of JSON.parse(raw) as [number, string][]) {
      if (Number.isFinite(id) && typeof name === 'string') stationNames.set(id, name);
    }
  } catch {
    // 本地存储损坏时当作没有
  }
};

const persist = (): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    const entries = [...stationNames.entries()].slice(-STORAGE_LIMIT);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // 配额满了不影响功能
  }
};

export const getCachedStationName = (id: number): string | undefined => {
  restore();
  return stationNames.get(id);
};

export interface NameRow {
  id: number;
  name: string;
  category: string;
}

/** 解析一批 id；只要有一个 id 无效 ESI 就整批返回 404，这时对半拆开重试，把无效的隔离出来 */
export async function fetchNames(ids: number[]): Promise<NameRow[]> {
  const viaBackend = await backendNames(ids);
  if (viaBackend) {
    return viaBackend;
  }
  const response = await esiFetch(`${ESI_BASE}/universe/names`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ids),
  });
  if (response.ok) {
    return (await response.json()) as EsiPost<'/universe/names'>;
  }
  if (response.status === 404 && ids.length > 1) {
    const middle = Math.ceil(ids.length / 2);
    const [left, right] = await Promise.all([
      fetchNames(ids.slice(0, middle)),
      fetchNames(ids.slice(middle)),
    ]);
    return [...left, ...right];
  }
  if (response.status === 404) {
    return [];
  }
  throw new Error(`ESI names request failed: HTTP ${response.status}`);
}

/**
 * 角色、军团、联盟的名称：先问后端（击杀入库时已经登记并补全，一次请求拿完），
 * 后端没有的、或者后端不可用时，再走原来的路径（后端 ESI 缓存或直连 ESI）。
 */
export async function fetchEntityNames(ids: number[]): Promise<NameRow[]> {
  const local = await backendKillNames(ids);
  if (!local) {
    return fetchNames(ids);
  }
  if (local.unknown.length === 0) {
    return local.known;
  }
  return [...local.known, ...(await fetchNames(local.unknown))];
}

/**
 * 批量解析 NPC 空间站名称：去重、只请求没缓存过的、同一批 id 并发调用合并。
 * 返回所有已知名称（含之前缓存的）；解析失败的站没有条目，调用方回退显示星系名。
 */
export async function resolveStationNames(ids: Iterable<number>): Promise<Map<number, string>> {
  restore();
  const wanted = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0 && !isStructureId(id));
  const missing = wanted.filter((id) => !stationNames.has(id) && !failed.has(id));
  const waiting = missing.filter((id) => inflight.has(id)).map((id) => inflight.get(id)!);
  const fresh = missing.filter((id) => !inflight.has(id));

  if (fresh.length > 0) {
    const tasks: Promise<void>[] = [];
    for (let start = 0; start < fresh.length; start += NAMES_BATCH) {
      const chunk = fresh.slice(start, start + NAMES_BATCH);
      const task = fetchNames(chunk)
        .then((rows) => {
          for (const row of rows) {
            if (row.category === 'station') stationNames.set(row.id, row.name);
          }
          for (const id of chunk) {
            if (!stationNames.has(id)) failed.add(id);
          }
          persist();
        })
        .catch((error: unknown) => {
          // 限流或网络问题：这次不记为失败，下次点开还会再试
          console.warn('Station name lookup failed:', (error as Error)?.message);
        })
        .finally(() => {
          for (const id of chunk) inflight.delete(id);
        });
      for (const id of chunk) inflight.set(id, task);
      tasks.push(task);
    }
    waiting.push(...tasks);
  }

  await Promise.all(waiting);
  return new Map(wanted.flatMap((id) => (stationNames.has(id) ? [[id, stationNames.get(id)!] as const] : [])));
}

/** 建筑名只放内存：能不能看到取决于角色的 docking 权限，不跨角色共用 */
const structureNames = new Map<string, string>();
const structureFailed = new Set<string>();

export const getCachedStructureName = (characterId: number, id: number): string | undefined =>
  structureNames.get(`${characterId}|${id}`);

/**
 * 玩家建筑名。没有权限（403）、建筑不存在（404）等一律返回 undefined（调用方保留「建筑」标记）；
 * 需要重新登录或被限流时照常抛出，让调用方决定是否提示。
 */
export async function resolveStructureName(
  characterId: number,
  structureId: number,
): Promise<string | undefined> {
  const key = `${characterId}|${structureId}`;
  const known = structureNames.get(key);
  if (known) return known;
  if (structureFailed.has(key)) return undefined;
  try {
    const { data } = await esiAuthedGet<EsiGet<'/universe/structures/{structure_id}'>>(`/universe/structures/${structureId}/`, {
      characterId,
      scope: SCOPE_STRUCTURES,
    });
    if (data.name) {
      structureNames.set(key, data.name);
      return data.name;
    }
  } catch (error) {
    if (isEsiRequestError(error) && (error.kind === 'notFound' || error.status === 403)) {
      structureFailed.add(key);
      return undefined;
    }
    throw error;
  }
  structureFailed.add(key);
  return undefined;
}

/** 测试用 */
export const resetNameCaches = (): void => {
  stationNames.clear();
  failed.clear();
  inflight.clear();
  structureNames.clear();
  structureFailed.clear();
  restored = false;
};
