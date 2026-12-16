import { describe, expect, it } from 'vitest';
import type { BattleUnit } from '../analysis';
import { findSimilarGroups } from '../similar';
import { at, crew, kill, MINUTE, range } from './helpers';

const battleAt = (startMinutes: number, attackers = crew(9, 901, 6), victimBase = 100): BattleUnit => {
  const kills = range(0, 3).map((i) =>
    kill(startMinutes + i, { a: 1, ch: victimBase + startMinutes + i }, attackers),
  );
  return {
    id: kills[0]!.killmailID,
    level: 'battle',
    systems: [30_000_001],
    startedAt: at(startMinutes),
    endedAt: at(startMinutes + 2),
    kills,
  };
};

describe('findSimilarGroups', () => {
  it('同一批人每 1 到 2 小时打一场、共 10 场跨 15 小时 → 分成几个组，每组跨度 <= 6 小时', () => {
    const battles = range(0, 10).map((i) => battleAt(i * 90));
    const groups = findSimilarGroups(battles);
    expect(groups.length).toBeGreaterThanOrEqual(2);
    for (const group of groups) {
      const members = battles.filter((battle) => group.battleIds.includes(battle.id));
      const span =
        Math.max(...members.map((battle) => Date.parse(battle.endedAt))) -
        Math.min(...members.map((battle) => Date.parse(battle.startedAt)));
      expect(span).toBeLessThanOrEqual(6 * 60 * MINUTE);
      expect(group.battleIds.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('击杀不到 3 封的战斗不参与；对手不同的不成组', () => {
    const small: BattleUnit = { ...battleAt(0), kills: battleAt(0).kills.slice(0, 2) };
    expect(findSimilarGroups([small, battleAt(60)])).toEqual([]);
    expect(findSimilarGroups([battleAt(0), battleAt(60, crew(8, 801, 6))])).toEqual([]);
  });

  it('组内按开始时间排序，id 是最早一场的 id', () => {
    const [first, second, third] = [battleAt(0), battleAt(100), battleAt(200)];
    const [group] = findSimilarGroups([third, first, second]);
    expect(group!.id).toBe(first.id);
    expect(group!.battleIds).toEqual([first.id, second.id, third.id]);
  });
});
