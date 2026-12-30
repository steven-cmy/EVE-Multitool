import { backendSettled, isBackendOnline } from '@/core/backend';
import { hasLpOffers } from '@/core/backend/loyalty';
import { getNpcSells, type NpcSells } from '@/core/capabilities/prices';
import { byFlags } from '@/core/modules/typeTabs';

/** 「获得来源」里的三块，顺序就是页面上的顺序 */
export const SOURCES = ['npc', 'lp', 'mission'] as const;
export type Source = (typeof SOURCES)[number];

/** 没有后端时不知道 NPC 有没有卖，是 undefined */
export const loadNpcSells = async (typeID: number): Promise<NpcSells | undefined> => {
  await backendSettled();
  return isBackendOnline() ? getNpcSells(typeID) : undefined;
};

/** 每一块各自判断有没有内容，一块查不到不影响另外两块 */
const has: Record<Source, (typeID: number) => Promise<boolean>> = {
  // 先看 NPC 军团的买卖清单（小索引），在里面的才去查卖单，其余物品不发请求
  async npc(typeID) {
    if (!(await byFlags(typeID, (flags) => flags.npcTraded))) return false;
    try {
      return !!(await loadNpcSells(typeID))?.orders.length;
    } catch {
      // 有可能在卖，只是这次没有取到：照样显示这一块，里面有错误和重试
      return true;
    }
  },
  // 只在确实能兑换时显示：清单读不到时不显示
  async lp(typeID) {
    try {
      return await hasLpOffers(typeID);
    } catch (error) {
      console.error('[type tabs] cannot read the LP store item list, hiding LP offers:', error);
      return false;
    }
  },
  mission: (typeID) => byFlags(typeID, (flags) => flags.missionReward),
};
export const hasSource = (source: Source, typeID: number): Promise<boolean> => has[source](typeID);

/** 有任何一块就是 true，不等其余的查完 */
export const hasAnySource = (typeID: number): Promise<boolean> =>
  new Promise((resolve) => {
    const checks = SOURCES.map(async (source) => {
      const found = await hasSource(source, typeID);
      if (found) resolve(true);
    });
    void Promise.all(checks).then(() => resolve(false));
  });
