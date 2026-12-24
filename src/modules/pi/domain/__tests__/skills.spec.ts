import { describe, expect, it } from 'vitest';
import { commandCenterAt, linkLoad, maxColonies, maxCommandCenterLevel, remoteSensingRangeLy } from '@/shared/planetary/skills';

describe('PI 技能', () => {
  it('殖民地数 = 1 + Interplanetary Consolidation 等级', () => {
    expect([0, 1, 5].map(maxColonies)).toEqual([1, 2, 6]);
  });
  it('遥感范围 0/1/3/5/7/9 光年', () => {
    expect([0, 1, 2, 3, 4, 5].map(remoteSensingRangeLy)).toEqual([0, 1, 3, 5, 7, 9]);
  });
  it('指挥中心等级受 Command Center Upgrades 限制；0 级数值与 SDE 一致', () => {
    expect(maxCommandCenterLevel(3)).toBe(3);
    expect(maxCommandCenterLevel(9)).toBe(5);
    expect(commandCenterAt(0)).toMatchObject({ cpu: 1675, power: 6000, fromSde: true });
    expect(commandCenterAt(5)).toMatchObject({ cpu: 25415, power: 19000 });
  });
  it('链路负载公式', () => {
    expect(linkLoad(10)).toEqual({ cpu: 17, power: 11.5 });
  });
});
