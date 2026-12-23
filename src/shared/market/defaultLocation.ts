import { getCharacterLocation } from '@/core/esi/location';
import { SCOPE_LOCATION } from '@/core/esi/scopes';
import { DEFAULT_HUB_KEY, getTradeHub } from '@/core/capabilities/prices/hubs';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useMarketPageStore } from './MarketPageStore';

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
let latest = 0;

/**
 * 把市场页的星系设为默认位置。用户自己选过星系时不动；自动模式每次打开页面只查一次角色位置。
 * `changed`：刚在设置里改了默认位置，立即生效。
 */
export async function applyDefaultLocation(changed = false): Promise<void> {
  if (applied && !changed) return;
  applied = true;
  const store = useMarketPageStore();
  if (store.chosen) return;
  const mine = ++latest;
  const choice = store.defaultLocation;
  const target =
    choice.kind === 'system'
      ? choice.id
      : ((await characterSystemId()) ?? getTradeHub(DEFAULT_HUB_KEY)!.systemId);
  // 查角色位置期间用户可能已经自己选了，或又改了设置
  if (mine === latest && !store.chosen) await store.moveTo(target);
}

/** 给测试用 */
export const resetDefaultLocationApplied = (): void => {
  applied = false;
};
