import { describe, expect, it } from 'vitest';
import {
  canLock,
  clickModule,
  COMBAT_MODULES,
  cycleLeft,
  healthOf,
  openingStates,
  MINING_MODULES,
  retarget,
} from '../combat';
import { SAMPLES } from '../samples';
import { buildScene } from '../scenes';

const scram = COMBAT_MODULES.find((module) => module.typeID === 448)!;
const mwd = COMBAT_MODULES.find((module) => module.typeID === 440)!;
const byID = (id: string) => SAMPLES.find((item) => item.id === id)!;

describe('装备按钮', () => {
  it('对当前目标启动，再点一次要跑完这一轮，期间点不动', () => {
    const active = clickModule(scram, { status: 'idle' }, 'war', 1000);
    expect(active).toEqual({ status: 'active', since: 1000, target: 'war' });
    const stopping = clickModule(scram, active, 'war', 2000);
    expect(stopping).toEqual({ status: 'stopping', since: 1000, target: 'war' });
    expect(clickModule(scram, stopping, 'war', 2500)).toBe(stopping);
    expect(cycleLeft(scram, 1000, 8000)).toBe(3000);
  });

  it('没有目标时等玩家选，选了就启动，再点一次取消', () => {
    const waiting = clickModule(scram, { status: 'idle' }, undefined, 0);
    expect(waiting).toEqual({ status: 'waiting' });
    expect(clickModule(scram, waiting, undefined, 0)).toEqual({ status: 'idle' });
    expect(retarget(scram, waiting, [], undefined, 5)).toBe(waiting);
    expect(retarget(scram, waiting, ['war'], 'war', 5)).toEqual({
      status: 'active',
      since: 5,
      target: 'war',
    });
  });

  it('对自己用的装备不需要目标，也不受解锁影响', () => {
    const active = clickModule(mwd, { status: 'idle' }, undefined, 0);
    expect(active.status).toBe('active');
    expect(retarget(mwd, active, [], undefined, 1)).toBe(active);
  });

  it('换当前目标不影响已经启动的装备，解锁它的目标才停', () => {
    const active = clickModule(scram, { status: 'idle' }, 'war', 0);
    expect(retarget(scram, active, ['war', 'criminal'], 'criminal', 1)).toBe(active);
    expect(retarget(scram, active, ['criminal'], 'criminal', 1)).toEqual({ status: 'idle' });
  });

  it('开场时有装备在打第一个和第二个目标', () => {
    const states = openingStates(COMBAT_MODULES, ['a', 'b'], 0);
    expect(states.map((state) => ('target' in state ? state.target : state.status))).toEqual([
      'a',
      'b',
      'a',
      'idle',
      'active',
      'idle',
    ]);
  });
});

describe('挖矿场景的装备', () => {
  it('两个采矿器各采一块；只锁定一块时都采它，没有锁定时不启动', () => {
    const targets = (locked: string[]) =>
      openingStates(MINING_MODULES, locked, 0)
        .slice(0, 2)
        .map((state) => ('target' in state ? state.target : state.status));
    expect(targets(['a', 'b'])).toEqual(['a', 'b']);
    expect(targets(['a'])).toEqual(['a', 'a']);
    expect(targets([])).toEqual(['idle', 'idle']);
  });
});

describe('假血量', () => {
  it('先掉护盾，再掉装甲，再掉结构，并且不会掉光', () => {
    const all = [...SAMPLES, ...buildScene('fleets').objects].flatMap(
      (object) => healthOf(object) ?? [],
    );
    expect(all.length).toBeGreaterThan(200);
    expect(all.filter((item) => item.armor < 1 && item.shield > 0)).toEqual([]);
    expect(all.filter((item) => item.hull < 1 && item.armor > 0)).toEqual([]);
    expect(all.filter((item) => item.hull <= 0)).toEqual([]);
    expect(healthOf(byID('war'))).toEqual(healthOf(byID('war')));
  });

  it('矿石和气云没有血量，行星和虫洞不能锁定', () => {
    expect(healthOf(byID('rock'))).toBeUndefined();
    expect(canLock(byID('planet'))).toBe(false);
    expect(canLock(byID('rock'))).toBe(true);
    const ores = [...buildScene('ice').objects, ...buildScene('gas').objects].filter((item) =>
      [465, 711].includes(item.groupID),
    );
    expect(ores.length).toBeGreaterThan(10);
    expect(ores.every((item) => canLock(item) && !healthOf(item))).toBe(true);
    const hole = buildScene('gas').objects.find((item) => item.groupID === 988)!;
    expect(canLock(hole)).toBe(false);
  });
});
