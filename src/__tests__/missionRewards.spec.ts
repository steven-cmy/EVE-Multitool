// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createMissionRewardsCollector } from '../../scripts/missionRewards.mjs';

const pay = (rewardTypeID: number, rewardQuantity: number) => ({ rewardTypeID, rewardQuantity });
const collector = createMissionRewardsCollector();
for (const record of [
  // ISK 不算；限时奖励带时限
  {
    missionID: 1,
    name: { en: 'A', zh: '甲' },
    factionID: 500001,
    missionRewards: { reward: pay(29, 5), bonusReward: pay(34, 2), bonusTimeInterval: 180 },
  },
  // 副本页只留了 3 号，要指向它
  {
    missionID: 4,
    name: { en: 'B' },
    killMission: { dungeonID: 50 },
    missionRewards: { reward: pay(35, 1) },
  },
  // 副本没有页面
  {
    missionID: 5,
    name: { en: 'C' },
    killMission: { dungeonID: 51 },
    missionRewards: { reward: pay(35, 1) },
  },
  // 史诗任务的一步：势力和等级来自任务线和代理人
  { missionID: 6, name: { en: 'D' }, missionRewards: { reward: pay(36, 1) } },
  { missionID: 7, name: { en: 'E' }, missionRewards: { reward: pay(29, 5) } },
  { missionID: 8, name: { en: 'F' }, missionRewards: { reward: { rewardQuantity: 1 } } },
  { missionID: 9, name: { en: 'G' } },
]) {
  collector.addMission(record);
}
const file = collector.finish(
  [
    { id: 40, name: { en: 'Arc' }, factionID: 500002, steps: [{ id: 6, agentID: 90 }] },
    { id: 41, name: { en: 'Other' }, steps: [{ id: 7, agentID: 90 }] },
  ],
  new Map([[90, 4]]),
  {
    names: [{ en: 'B' }],
    missions: [[3, 0, 50, 0, 0, 35, 1, 0, 0, 0]],
    missionDungeons: [[50, 500010, 3]],
    counts: [[50, 1, 0, 0, 0, 0]],
  },
);

describe('任务给的物品', () => {
  it('只收物品奖励，ISK 和没有写物品的不要', () => {
    expect(file.missions.map(([[name]]) => file.names[name]!.en)).toEqual(['A', 'B', 'C', 'D']);
    expect(file.missions[0]).toEqual([[0, 500001, 0, 0, 0, 0, 0], [[34, 2, 1, 180]]]);
  });

  it('副本指向副本页里留下的那条任务，没有页面的不给', () => {
    expect(file.missions[1]![0]).toEqual([1, 0, 3, 50, 3, 500010, 0]);
    expect(file.missions[2]![0]).toEqual([2, 0, 0, 0, 0, 0, 0]);
  });

  it('史诗任务的势力取任务线的，等级取代理人的；只列用到的任务线', () => {
    expect(file.missions[3]![0]).toEqual([3, 500002, 4, 0, 0, 0, 40]);
    expect(file.arcs).toEqual([[40, { en: 'Arc' }]]);
  });
});
