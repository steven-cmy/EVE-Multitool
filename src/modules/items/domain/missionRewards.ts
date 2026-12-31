import { loadJson } from '@/core/sde/relations';
import type { Localized } from '@/core/sde/types';

/** public/sde/mission-rewards.json，由 scripts/missionRewards.mjs 生成；每一列的意思写在那里，没有的是 0 */
export interface MissionRewardsFile {
  names: Localized[];
  arcs: [id: number, name: Localized][];
  missions: [
    about: [
      name: number,
      faction: number,
      level: number,
      dungeon: number,
      page: number,
      siteFaction: number,
      arc: number,
    ],
    items: [typeID: number, count: number, bonus: number, minutes: number][],
  ][];
}

/** 同一个任务的一种：不同势力、等级或史诗任务线各算一种 */
export interface MissionVariant {
  /** 发布任务的势力；0 = SDE 没有写 */
  factionID: number;
  /** 副本所属的势力，只在没有写发布势力时用来区分 */
  siteFactionID: number;
  /** 0 = SDE 没有写 */
  level: number;
  /** 有页面的副本，和副本页里对应的任务 */
  dungeon?: { id: number; mission: number };
  arc?: { id: number; name: Localized };
}
export interface MissionReward {
  key: string;
  name: Localized;
  count: number;
  /** 限时奖励：要在接任务后多少分钟内完成；0 = 是限时奖励，但没有写时限 */
  minutes?: number;
  variants: MissionVariant[];
}

/** SDE 里的“未知”势力 */
const UNKNOWN_FACTION = 500021;
const factionOf = (id: number) => (id === UNKNOWN_FACTION ? 0 : id);

/** 给这个物品的任务：同名、同数量、同时限的合成一条，列出它的各种版本 */
export function missionRewardsOf(file: MissionRewardsFile, wanted: number): MissionReward[] {
  const arcs = new Map(file.arcs);
  const rewards = new Map<string, MissionReward>();
  const seen = new Set<string>();
  for (const [about, items] of file.missions) {
    const [name, faction, level, dungeon, page, siteFaction, arc] = about;
    for (const [typeID, count, bonus, minutes] of items) {
      if (typeID !== wanted) continue;
      const key = [name, count, bonus, minutes].join();
      let reward = rewards.get(key);
      if (!reward) {
        reward = {
          key,
          name: file.names[name]!,
          count,
          minutes: bonus ? minutes : undefined,
          variants: [],
        };
        rewards.set(key, reward);
      }
      const look = [key, faction, faction ? 0 : siteFaction, level, dungeon, arc].join();
      if (seen.has(look)) continue;
      seen.add(look);
      reward.variants.push({
        factionID: factionOf(faction),
        siteFactionID: factionOf(siteFaction),
        level,
        dungeon: dungeon ? { id: dungeon, mission: page } : undefined,
        arc: arc ? { id: arc, name: arcs.get(arc) ?? {} } : undefined,
      });
    }
  }
  return [...rewards.values()];
}

export const loadMissionRewards = loadJson<MissionRewardsFile>('mission-rewards.json');
