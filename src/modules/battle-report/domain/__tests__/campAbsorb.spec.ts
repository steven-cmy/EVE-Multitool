import { describe, expect, it } from 'vitest';
import { clusterEngagements } from '../engagement';
import type { BattleKill } from '../types';
import { kill, plainEnv } from './helpers';

/** 蹲点吸收：同一个人在同一处接连打不同的组织 */

const camper = { a: 9, ch: 901 };
const at = (x: number) => ({ position: { x, y: 0, z: 0 } });

/** 联盟 `alliance` 在 `minute` 起连续两封损失 */
const losses = (minute: number, alliance: number, attackers = [camper], x = 0): BattleKill[] => [
  kill(minute, { a: alliance, ch: alliance * 100 + 1 }, attackers, at(x)),
  kill(minute + 1, { a: alliance, ch: alliance * 100 + 2 }, attackers, at(x)),
];

const sizes = (kills: BattleKill[]) =>
  clusterEngagements(kills, { env: plainEnv }).engagements.map((e) => e.kills.length);

describe('蹲点吸收', () => {
  it('同一角色 5 分钟内在同一处打不同组织 → 一场，可以连锁', () => {
    expect(sizes([...losses(0, 1), ...losses(5, 2), ...losses(10, 3)])).toEqual([6]);
  });

  it('单封的组也能并进来', () => {
    const single = kill(4, { c: 98_000_002, ch: 7 }, [camper], at(0));
    expect(sizes([...losses(0, 1), single])).toEqual([3]);
  });

  it('间隔超过 5 分钟 → 不合并', () => {
    expect(sizes([...losses(0, 1), ...losses(7, 2)])).toEqual([2, 2]);
  });

  it('相距超过 10000 公里 → 不合并', () => {
    expect(sizes([...losses(0, 1), ...losses(3, 2, [camper], 20_000_000)])).toEqual([2, 2]);
  });

  it('缺位置 → 不合并', () => {
    const second = losses(3, 2).map((k) => ({ ...k, position: undefined }));
    expect(sizes([...losses(0, 1), ...second])).toEqual([2, 2]);
  });

  it('没有共同的攻击者角色（只是同一阵营）→ 不合并', () => {
    expect(sizes([...losses(0, 1), ...losses(3, 2, [{ a: 9, ch: 902 }])])).toEqual([2, 2]);
  });

  it('合并后跨度不超过 3 小时', () => {
    const chain = Array.from({ length: 50 }, (_, i) =>
      kill(i * 4, { a: 100 + i, ch: 5000 + i }, [camper], at(0)),
    );
    const { engagements } = clusterEngagements(chain, { env: plainEnv });
    expect(engagements.length).toBeGreaterThan(0);
    for (const e of engagements) {
      expect(Date.parse(e.endedAt) - Date.parse(e.startedAt)).toBeLessThanOrEqual(3 * 3_600_000);
    }
    expect(engagements.reduce((n, e) => n + e.kills.length, 0)).toBeGreaterThanOrEqual(46);
  });
});
