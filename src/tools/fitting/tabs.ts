import type { Fit } from '@eveshipfit/dogma-engine';

export const MAX_TABS = 8;

/**
 * 新装配（选船体、导入、分享链接）该放到哪里：当前标签页是空的就用它，
 * 否则开新标签页；开满了返回 `full`，绝不覆盖已有装配。
 */
export function newFitTarget(
  tabCount: number,
  activeFit: Fit | undefined,
): 'reuse' | 'new' | 'full' {
  if (activeFit && activeFit.ship.type_id <= 0 && activeFit.items.length === 0) {
    return 'reuse';
  }
  return tabCount >= MAX_TABS ? 'full' : 'new';
}
