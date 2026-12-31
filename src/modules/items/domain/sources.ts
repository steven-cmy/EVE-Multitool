import { backendSettled, isBackendOnline } from '@/core/backend';
import { hasLpOffers } from '@/core/backend/loyalty';
import { getNpcSells, type NpcSells } from '@/core/capabilities/prices';
import { byFlags } from '@/core/modules/typeTabs';
import { getGroup, type SdeType } from '@/core/sde';
import { isDirectSkill } from './directSkills';

/** 「获得来源」里的几块，顺序就是页面上的顺序 */
export const SOURCES = ['direct', 'npc', 'lp', 'mission', 'dungeon'] as const;
export type Source = (typeof SOURCES)[number];

/** 没有后端时不知道 NPC 有没有卖，是 undefined */
export const loadNpcSells = async (typeID: number): Promise<NpcSells | undefined> => {
  await backendSettled();
  return isBackendOnline() ? getNpcSells(typeID) : undefined;
};

/**
 * NPC 有没有在卖；没有后端时不知道，是 undefined。
 * 先看 NPC 军团的买卖清单（小索引），在里面的才去查卖单，其余物品不发请求。
 */
const isNpcSelling = async (typeID: number): Promise<boolean | undefined> => {
  if (!(await byFlags(typeID, (flags) => flags.npcTraded))) return false;
  const sells = await loadNpcSells(typeID);
  return sells && sells.orders.length > 0;
};

/** 每一块各自判断有没有内容，一块查不到不影响其余的 */
const has: Record<Source, (type: SdeType) => Promise<boolean>> = {
  // 卖单取不到时不知道能不能直接购买，不显示。两样同时查，这样和下面的 npc 共用一次请求，失败时也不多发
  async direct(type) {
    try {
      const [selling, group] = await Promise.all([
        isNpcSelling(type.typeID),
        getGroup(type.groupID),
      ]);
      return selling !== undefined && isDirectSkill(type, group?.categoryID, selling);
    } catch {
      return false;
    }
  },
  async npc({ typeID }) {
    try {
      return (await isNpcSelling(typeID)) ?? false;
    } catch {
      // 有可能在卖，只是这次没有取到：照样显示这一块，里面有错误和重试
      return true;
    }
  },
  // 只在确实能兑换时显示：清单读不到时不显示
  async lp({ typeID }) {
    try {
      return await hasLpOffers(typeID);
    } catch (error) {
      console.error('[type tabs] cannot read the LP store item list, hiding LP offers:', error);
      return false;
    }
  },
  mission: ({ typeID }) => byFlags(typeID, (flags) => flags.missionReward),
  dungeon: ({ typeID }) => byFlags(typeID, (flags) => flags.dungeonDrop),
};
export const hasSource = (source: Source, type: SdeType): Promise<boolean> => has[source](type);

/** 有任何一块就是 true，不等其余的查完 */
export const hasAnySource = (type: SdeType): Promise<boolean> =>
  new Promise((resolve) => {
    const checks = SOURCES.map(async (source) => {
      const found = await hasSource(source, type);
      if (found) resolve(true);
    });
    void Promise.all(checks).then(() => resolve(false));
  });
