import { describe, expect, it } from 'vitest';
import { agentAccess, SOCIAL_SKILLS } from '../agentAccess';

const AGENT = { id: 11, corporationID: 100, factionID: 500001 };
const access = (
  level: number,
  standings: [number, number][],
  skills: Record<number, number> = {},
  factionID = AGENT.factionID,
  kind = 'basic',
) =>
  agentAccess(
    { ...AGENT, level, factionID, kind },
    { standings: new Map(standings), skill: (id) => skills[id] ?? 0 },
  );

describe('能不能接代理人的任务', () => {
  it('没有声望时只有一级能接，其余差的就是要求的声望', () => {
    expect([1, 2, 3, 4, 5].map((level) => access(level, []))).toEqual([
      { open: true, gap: 0 },
      { open: false, gap: 1 },
      { open: false, gap: 3 },
      { open: false, gap: 5 },
      { open: false, gap: 7 },
    ]);
  });
  it('代理人、军团、势力有一个达到就行，差多少按最高的算', () => {
    expect(access(3, [[100, 3]])).toEqual({ open: true, gap: 0 });
    expect(access(3, [[11, 3]]).open).toBe(true);
    const { open, gap } = access(4, [
      [11, 1],
      [100, 4.47],
      [500001, 2],
    ]);
    expect(open).toBe(false);
    expect(gap).toBeCloseTo(0.53);
  });
  it('正声望加关系学，海盗势力改用犯罪关系，负声望加外交', () => {
    // 4 + 6 × 4% × 5 = 5.2
    expect(access(4, [[500001, 4]], { [SOCIAL_SKILLS.connections]: 5 }).open).toBe(true);
    expect(access(4, [[500010, 4]], { [SOCIAL_SKILLS.connections]: 5 }, 500010).open).toBe(false);
    expect(access(4, [[500010, 4]], { [SOCIAL_SKILLS.criminal]: 5 }, 500010).open).toBe(true);
    // -3 + 13 × 4% × 5 = -0.4
    const mixed: [number, number][] = [
      [100, 8],
      [500001, -3],
    ];
    expect(access(4, mixed).open).toBe(false);
    expect(access(4, mixed, { [SOCIAL_SKILLS.diplomacy]: 5 }).open).toBe(true);
  });
  it('有一个不高于 -2 时只剩一级，而且不写差多少；一级什么声望都行', () => {
    const hostile: [number, number][] = [
      [100, 8],
      [500001, -2],
    ];
    expect(access(2, hostile)).toEqual({ open: false });
    expect(access(1, hostile).open).toBe(true);
    expect(access(1, [[11, -9]])).toEqual({ open: true, gap: 0 });
  });
  it('研究代理人：军团够，或者势力够而且军团最多低 2；代理人自己的声望不算', () => {
    const research = (level: number, standings: [number, number][]) =>
      access(level, standings, {}, AGENT.factionID, 'research');
    expect(research(1, []).open).toBe(true);
    expect(research(1, [[100, -3], [500001, -3]]).gap).toBeCloseTo(1);
    expect(research(3, [[100, 3]]).open).toBe(true);
    expect(research(3, [[11, 9]])).toEqual({ open: false, gap: 3 });
    // 势力够但军团是 0，离 1 还差 1
    expect(research(3, [[500001, 5]])).toEqual({ open: false, gap: 1 });
    expect(research(3, [[500001, 5], [100, 1]]).open).toBe(true);
    expect(research(3, [[100, 5], [500001, -2]])).toEqual({ open: false });
  });
});
