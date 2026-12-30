/**
 * 哪些任务给物品：物品页的「获得来源」用。全部来自 SDE 的 missions，个别任务才写明奖励，
 * 没有写的由代理人按等级和声望算，这里没有。ISK 不算物品。
 */
import { cleanName } from './dungeons.mjs';

const ISK = 29;
const idOf = (record) => Object.values(record)[0];

export function createMissionRewardsCollector() {
  const missions = [];
  return {
    addMission(record) {
      const { missionRewards: rewards, name } = record;
      const items = [
        [rewards?.reward, 0],
        [rewards?.bonusReward, 1],
      ]
        .filter(([goods]) => goods?.rewardTypeID && goods.rewardTypeID !== ISK)
        .map(([goods, bonus]) => [
          goods.rewardTypeID,
          goods.rewardQuantity || 1,
          bonus,
          // 单位是分钟；个别限时奖励没有写时限
          bonus ? (rewards.bonusTimeInterval ?? 0) : 0,
        ]);
      if (name && items.length > 0) {
        missions.push({
          id: idOf(record),
          name: cleanName(name),
          factionID: record.factionID ?? 0,
          dungeonID: record.killMission?.dungeonID ?? 0,
          items,
        });
      }
    },
    /**
     * @param arcs epic-arcs.json 的 arcs
     * @param levels 代理人 → 等级
     * @param dungeons 写好的 dungeons.json：只有它收录的副本才有页面。沿用的旧文件可能缺几列，缺了就当没有页面
     */
    finish(
      arcs,
      levels,
      { names: siteNames = [], missions: listed = [], missionDungeons = [], counts = [] },
    ) {
      const steps = new Map(
        arcs.flatMap((arc) =>
          arc.steps.map((step) => [step.id, { arc, level: levels.get(step.agentID) ?? 0 }]),
        ),
      );
      const known = new Set(counts.map(([id]) => id));
      const sites = new Map(missionDungeons.map(([id, ...about]) => [id, about]));
      // 副本页里同一个任务的几条记录只留了一条，要指向留下的那条
      const pages = new Map(
        listed.map(([id, name, dungeon]) => [`${dungeon}|${siteNames[name].en}`, id]),
      );
      const names = [];
      const nameIndex = new Map();
      const indexOf = (name) => {
        const key = JSON.stringify(name);
        if (!nameIndex.has(key)) nameIndex.set(key, names.push(name) - 1);
        return nameIndex.get(key);
      };
      const rows = missions
        .sort((a, b) => a.id - b.id)
        .map(({ id, name, factionID, dungeonID, items }) => {
          const step = steps.get(id);
          const [siteFaction = 0, siteLevel = 0] = sites.get(dungeonID) ?? [];
          const row = [
            indexOf(name),
            factionID || step?.arc.factionID || 0,
            step?.level || siteLevel,
            known.has(dungeonID) ? dungeonID : 0,
            pages.get(`${dungeonID}|${name.en}`) ?? 0,
            siteFaction,
            step?.arc.id ?? 0,
          ];
          return [row, items];
        });
      return {
        names,
        /** [史诗任务线, 名称] */
        arcs: arcs
          .filter((arc) => rows.some(([row]) => row[6] === arc.id))
          .map((arc) => [arc.id, arc.name]),
        /** [[名称序号, 发布任务的势力, 等级, 副本, 副本页里的任务, 副本的势力, 史诗任务线], [物品, 数量, 是否限时奖励, 限时（分钟）][]]；没有的是 0 */
        missions: rows,
      };
    },
  };
}
