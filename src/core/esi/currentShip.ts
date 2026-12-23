import { esiAuthedGet, esiAuthedPages } from './authed';
import type { EsiAssetRow } from './characterData';
import type { EsiGet } from './types';
import { SCOPE_ASSETS, SCOPE_SHIP } from './scopes';

/**
 * 当前驾驶的舰船与它的装配（只读）。
 * - `GET /characters/{id}/ship/`：需要 `esi-location.read_ship_type.v1`，ESI 缓存 5 秒；
 * - `GET /characters/{id}/assets/`：需要 `esi-assets.read_assets.v1`，ESI 缓存 3600 秒、分页；
 *   舰船在太空中时，资产里没有船体本身，但装备的 location_id 仍是该舰船的 item_id。
 * 请求都走 `esiAuthedGet/Pages`（遵守限流与缓存）；资产再按角色在内存里留 1 小时，
 * 重复点击不会重复请求。需要用户主动触发，不轮询。
 */
export type CurrentShip = EsiGet<'/characters/{character_id}/ship'>;

/** ESI 已保存装配的物品形态（引擎的 `load_esi_fitting` 接受它）。 */
export interface FittingItem {
  flag: string;
  quantity: number;
  type_id: number;
}
export interface ShipFitting {
  name: string;
  ship_type_id: number;
  items: FittingItem[];
}

const FITTED_FLAG = /^(HiSlot|MedSlot|LoSlot|RigSlot|SubSystemSlot|ServiceSlot|DroneBay|FighterBay|FighterTube)/;

/**
 * 资产行 → 装配：取 location_id 等于舰船 item_id 的、位于装备槽/无人机舱/舰载机舱的行。
 * 嵌套在已装备物品里的行（如装载的弹药，若 ESI 这样表示）带上父级的槽位标志；
 * 同一槽位标志上的第二行（弹药）原样保留，由引擎的 ESI 装配加载器决定它是弹药还是别的。
 */
export function fittingFromAssets(rows: readonly EsiAssetRow[], ship: CurrentShip): ShipFitting {
  const direct = rows.filter((r) => r.location_id === ship.ship_item_id && FITTED_FLAG.test(r.location_flag));
  const byId = new Map(direct.map((r) => [r.item_id, r]));
  const items: FittingItem[] = direct.map((r) => ({ flag: r.location_flag, quantity: r.quantity, type_id: r.type_id }));
  for (const r of rows) {
    const parent = byId.get(r.location_id);
    if (parent) items.push({ flag: parent.location_flag, quantity: r.quantity, type_id: r.type_id });
  }
  return { name: ship.ship_name, ship_type_id: ship.ship_type_id, items };
}

const ASSET_TTL_MS = 60 * 60 * 1000;
const assetCache = new Map<number, { at: number; rows: EsiAssetRow[] }>();

export const getCurrentShip = async (characterId: number): Promise<CurrentShip> =>
  (await esiAuthedGet<CurrentShip>(`/characters/${characterId}/ship/`, { characterId, scope: SCOPE_SHIP })).data;

async function allAssets(characterId: number, now: number): Promise<EsiAssetRow[]> {
  const hit = assetCache.get(characterId);
  if (hit && now - hit.at < ASSET_TTL_MS) return hit.rows;
  const rows = await esiAuthedPages<EsiAssetRow>(`/characters/${characterId}/assets/`, { characterId, scope: SCOPE_ASSETS }, (r) => r.item_id);
  assetCache.set(characterId, { at: now, rows });
  return rows;
}

/** 读取当前舰船和它的装配；缺 scope / 限流 / 未登录以 `EsiRequestError` 抛出。 */
export async function getCurrentFitting(characterId: number, now = Date.now()): Promise<ShipFitting> {
  const ship = await getCurrentShip(characterId);
  return fittingFromAssets(await allAssets(characterId, now), ship);
}

export const clearFittingCache = (): void => assetCache.clear();
