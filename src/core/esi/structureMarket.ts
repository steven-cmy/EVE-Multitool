import type { MarketOrder } from '../capabilities/prices/stats';
import { esiAuthedGet, isEsiRequestError, MAX_PAGES, EsiRequestError } from './authed';
import { isStructureId } from './names';
import type { EsiGet } from './types';
import { SCOPE_CHARACTER_ORDERS, SCOPE_STRUCTURE_MARKETS, SCOPE_STRUCTURES } from './scopes';

/**
 * 玩家建筑市场（登录后在前端取，各用户用自己的 ESI 配额，不经后端、不进共享快照）。
 *
 * ESI `GET /markets/structures/{id}`：需要 `esi-markets.structure_markets.v1` 且角色有进入该建筑的权限
 * （没有权限返回 403）；不能按物品过滤，只能按 `page` 翻完整订单簿（`X-Pages`），缓存 5 分钟。
 * 所以这里一个建筑的整本订单簿只取一次，按物品分组放在内存里 5 分钟；每一页的 HTTP 缓存
 * 与 `ETag`/304 由 `esiAuthedGet` 负责，429/Retry-After 与错误限额也在那一层处理。
 */

const BOOK_TTL_MS = 5 * 60_000;

type StructureOrder = MarketOrder & { order_id: number; system_id?: number };

interface Book {
  expires: number;
  byType: Map<number, StructureOrder[]>;
}

const books = new Map<string, Book>();
const loading = new Map<string, Promise<Book>>();
/** 没有权限（403）或已不存在（404）的建筑：本次会话不再问 */
const denied = new Set<string>();
const systems = new Map<string, number | undefined>();

const key = (characterId: number, structureId: number): string => `${characterId}|${structureId}`;

const fetchBook = async (characterId: number, structureId: number): Promise<Book> => {
  const request = (page: number) =>
    esiAuthedGet<EsiGet<'/markets/structures/{structure_id}'>>(`/markets/structures/${structureId}/`, {
      characterId,
      scope: SCOPE_STRUCTURE_MARKETS,
      params: { page },
    });
  const first = await request(1);
  const pages = first.pages ?? 1;
  if (pages > MAX_PAGES) {
    throw new EsiRequestError('http', `structure ${structureId} returned ${pages} pages; refusing to fetch all`);
  }
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => request(index + 2)));
  const byType = new Map<number, StructureOrder[]>();
  const seen = new Set<number>();
  for (const page of [first, ...rest]) {
    for (const order of page.data) {
      // 翻页期间订单可能在页间移动
      if (seen.has(order.order_id)) continue;
      seen.add(order.order_id);
      const list = byType.get(order.type_id);
      if (list) list.push(order);
      else byType.set(order.type_id, [order]);
    }
  }
  return { expires: Date.now() + BOOK_TTL_MS, byType };
};

const getBook = (characterId: number, structureId: number): Promise<Book> => {
  const id = key(characterId, structureId);
  const cached = books.get(id);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached);
  const running = loading.get(id);
  if (running) return running;
  const task = fetchBook(characterId, structureId)
    .then((book) => {
      books.set(id, book);
      return book;
    })
    .finally(() => loading.delete(id));
  loading.set(id, task);
  return task;
};

/** 建筑所在星系（`/universe/structures/{id}`，需要读建筑名的 scope）；取不到返回 undefined */
export async function getStructureSystem(characterId: number, structureId: number): Promise<number | undefined> {
  const id = key(characterId, structureId);
  if (systems.has(id)) return systems.get(id);
  try {
    const { data } = await esiAuthedGet<EsiGet<'/universe/structures/{structure_id}'>>(`/universe/structures/${structureId}/`, {
      characterId,
      scope: SCOPE_STRUCTURES,
    });
    systems.set(id, data.solar_system_id);
    return data.solar_system_id;
  } catch (error) {
    if (isEsiRequestError(error) && (error.kind === 'notFound' || error.status === 403)) {
      systems.set(id, undefined);
    }
    return undefined;
  }
}

/** 自己挂单所在的建筑（需要读自己挂单的 scope；失败当作没有） */
export async function listOrderStructureIds(characterId: number): Promise<number[]> {
  try {
    const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/orders'>>(`/characters/${characterId}/orders/`, {
      characterId,
      scope: SCOPE_CHARACTER_ORDERS,
    });
    return [...new Set(data.map((order) => order.location_id).filter(isStructureId))];
  } catch {
    return [];
  }
}

/** 只要某个星系 / 某个星域里的建筑；都不给 = 全部 */
export interface StructureFilter {
  systemId?: number;
  regionId?: number;
}

export interface StructureOrdersResult {
  orders: StructureOrder[];
  /** 参与的建筑数、已取到订单簿的建筑数 */
  total: number;
  loaded: number;
  /** 没有权限或已不存在 */
  denied: number;
  /** 其它失败（限流、网络、需要重新登录等） */
  failed: number;
}

export interface StructureOrdersRequest {
  characterId: number;
  typeId: number;
  /** 用户手动添加的建筑 */
  extraIds: number[];
  filter?: StructureFilter;
  /** 星系 → 星域（只有按星域过滤时用） */
  regionOf?: (systemId: number) => Promise<number | undefined>;
  onProgress?: (done: number, total: number) => void;
}

export async function getStructureOrders(request: StructureOrdersRequest): Promise<StructureOrdersResult> {
  const { characterId, typeId, filter } = request;
  const own = await listOrderStructureIds(characterId);
  const ids = [...new Set([...own, ...request.extraIds.filter(isStructureId)])].filter(
    (id) => !denied.has(key(characterId, id)),
  );

  const infos = await Promise.all(ids.map(async (id) => ({ id, systemId: await getStructureSystem(characterId, id) })));
  const wanted: typeof infos = [];
  for (const info of infos) {
    if (filter?.systemId !== undefined) {
      if (info.systemId === filter.systemId) wanted.push(info);
    } else if (filter?.regionId !== undefined) {
      if (info.systemId !== undefined && (await request.regionOf?.(info.systemId)) === filter.regionId) {
        wanted.push(info);
      }
    } else {
      wanted.push(info);
    }
  }

  const result: StructureOrdersResult = { orders: [], total: wanted.length, loaded: 0, denied: 0, failed: 0 };
  let done = 0;
  await Promise.all(
    wanted.map(async ({ id, systemId }) => {
      try {
        const book = await getBook(characterId, id);
        result.loaded++;
        for (const order of book.byType.get(typeId) ?? []) {
          result.orders.push({ ...order, system_id: order.system_id ?? systemId });
        }
      } catch (error) {
        if (isEsiRequestError(error) && (error.kind === 'notFound' || error.status === 403)) {
          denied.add(key(characterId, id));
          result.denied++;
        } else {
          result.failed++;
        }
      } finally {
        done++;
        request.onProgress?.(done, wanted.length);
      }
    }),
  );
  return result;
}

/** 测试用 */
export const resetStructureMarketCaches = (): void => {
  books.clear();
  loading.clear();
  denied.clear();
  systems.clear();
};
