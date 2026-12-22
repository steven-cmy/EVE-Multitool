import { getCharacterLocation } from '@/core/esi/location';
import { SCOPE_LOCATION } from '@/core/esi/scopes';
import { getSystemRow } from '@/core/sde/industry';
import { useTokenStore } from '@/core/sso/TokenStore';
import { DEFAULT_HUB_KEY, TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { useMarketStore } from './MarketStore';

/** 默认市场位置设置：自动（已登录用角色位置，否则 Jita）/ 指定交易中心 / 指定星域 */
export type DefaultLocation =
  | { kind: 'auto' }
  | { kind: 'hub'; key: string }
  | { kind: 'region'; id: number };

export type ResolvedLocation = { hubKey: string } | { regionId: number };

/**
 * 角色当前位置（离线时 ESI 给最后已知位置）对应的市场位置：
 * 所在星系正好是交易中心就用交易中心，否则用所在星域。拿不到（未登录、没授权、请求失败）返回 undefined。
 */
export async function characterMarketLocation(): Promise<ResolvedLocation | undefined> {
  const tokens = useTokenStore();
  const who = tokens.activeCharacter;
  if (!who || who.needsLogin || !who.scopes.includes(SCOPE_LOCATION)) return undefined;
  try {
    const { solar_system_id: systemId } = await getCharacterLocation(who.id);
    const hub = TRADE_HUBS.find((entry) => entry.systemId === systemId);
    if (hub) return { hubKey: hub.key };
    const regionId = (await getSystemRow(systemId))?.[3];
    return regionId ? { regionId } : undefined;
  } catch {
    return undefined;
  }
}

let applied = false;

/** 本次页面会话第一次进入市场页时，把市场位置设为默认位置；之后用户手动选的不再被覆盖 */
export async function applyDefaultLocation(): Promise<void> {
  if (applied) return;
  applied = true;
  const store = useMarketStore();
  const choice = store.defaultLocation;
  if (choice.kind === 'hub') {
    store.setHub(choice.key);
  } else if (choice.kind === 'region') {
    store.setRegion(choice.id);
  } else {
    const found = await characterMarketLocation();
    if (found && 'hubKey' in found) store.setHub(found.hubKey);
    else if (found) store.setRegion(found.regionId);
    else store.setHub(DEFAULT_HUB_KEY);
  }
}

/** 给测试用 */
export const resetDefaultLocationApplied = (): void => {
  applied = false;
};
