import { getCharacterLocation } from '@/core/esi/location';
import { SCOPE_LOCATION } from '@/core/esi/scopes';
import { DEFAULT_HUB_KEY, getTradeHub } from '@/core/capabilities/prices/hubs';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useMarketStore } from './MarketStore';

/** 默认市场位置设置：自动（已登录用角色位置，否则 Jita）/ 指定星系（任意星系） */
export type DefaultLocation = { kind: 'auto' } | { kind: 'system'; id: number };

/**
 * 角色当前所在星系（离线时 ESI 给最后已知位置）。
 * 拿不到（未登录、没授权、请求失败）返回 undefined。
 */
export async function characterSystemId(): Promise<number | undefined> {
  const tokens = useTokenStore();
  const who = tokens.activeCharacter;
  if (!who || who.needsLogin || !who.scopes.includes(SCOPE_LOCATION)) return undefined;
  try {
    return (await getCharacterLocation(who.id)).solar_system_id;
  } catch {
    return undefined;
  }
}

let applied = false;

/** 本次页面会话第一次进入市场页时，把所选星系设为默认位置；之后用户手动选的不再被覆盖 */
export async function applyDefaultLocation(): Promise<void> {
  if (applied) return;
  applied = true;
  const store = useMarketStore();
  const choice = store.defaultLocation;
  if (choice.kind === 'system') {
    await store.setSystem(choice.id);
    return;
  }
  const found = await characterSystemId();
  if (found !== undefined) await store.setSystem(found);
  else store.setHub(getTradeHub(DEFAULT_HUB_KEY)!.key);
}

/** 给测试用 */
export const resetDefaultLocationApplied = (): void => {
  applied = false;
};
