import { describe, expect, it } from 'vitest';
import {
  approachStart,
  damageOverTime,
  plainChain,
  profileTarget,
  type GraphMetric,
  type GraphOptions,
} from '../damageGraph';
import type { CombatProfile, CombatWeapon } from '../engine/combat';
import { parseGraph } from '../graphSettings';

/** 接近过程没有可以对照的工具，用能手算的例子核对 */

const VELOCITY = 5000;
const RAMP = 0.5;
const SHIP_RADIUS = 100;
/** 飞行 10 秒的射程（表面到表面） */
const REACH = VELOCITY * (10 - RAMP / 2) - SHIP_RADIUS;

const missile: CombatWeapon = {
  kind: 'missile',
  typeID: 1,
  volley: [0, 0, 1000, 0],
  cycle: 5000,
  delay: 0,
  reload: 0,
  ticks: { count: 1, interval: 0, delay: 0 },
  optimal: 0,
  falloff: 0,
  tracking: 0,
  signature: 0,
  explosionRadius: 0,
  explosionVelocity: 0,
  reductionFactor: 0,
  flight: { near: REACH, far: REACH, chance: 0, velocity: VELOCITY, ramp: RAMP, seconds: 10 },
  lockless: false,
  capitalOnly: false,
  blastRadius: 0,
  speed: 0,
  radius: 0,
};
const gun: CombatWeapon = {
  ...missile,
  kind: 'turret',
  flight: undefined,
  optimal: 10_000,
  falloff: 5000,
  tracking: 1000,
  signature: 40,
};

const ship = (weapon: CombatWeapon): CombatProfile =>
  ({
    radius: SHIP_RADIUS,
    lockRange: 200_000,
    droneRange: 60_000,
    weapons: [weapon],
    webs: [],
    painters: [],
    speed: plainChain(1000),
  }) as unknown as CombatProfile;

const options: GraphOptions = {
  resists: true,
  projected: true,
  lockRange: true,
  droneRange: true,
  drones: 'auto',
};

interface Setup {
  distance: number;
  /** 本舰速度比例和角度、目标速度（米/秒）和角度 */
  own?: [number, number];
  target?: [number, number];
  metric?: GraphMetric | 'damage';
  weapon?: CombatWeapon;
  approach?: boolean;
}

function run({
  distance,
  own = [0, 0],
  target = [0, 0],
  metric = 'dps',
  weapon = missile,
  approach = true,
}: Setup) {
  const points = damageOverTime(
    metric,
    60,
    ship(weapon),
    profileTarget({ resists: [0, 0, 0, 0], speed: target[0], signature: null, radius: 50 }),
    {
      distance,
      attackerSpeed: own[0],
      attackerAngle: own[1],
      targetSpeed: 1,
      targetAngle: target[1],
    },
    { ...options, approach },
  );
  return {
    first: points.find((point) => point.y > 0)?.x,
    at: (time: number) => points.reduce((last, { x, y }) => (x <= time ? y : last), 0),
  };
}

describe('按接近过程计算', () => {
  it('两船都不动：伤害晚一个飞行时间开始，DPS 和面板一样', () => {
    const { first, at } = run({ distance: 40_000 });
    expect(first).toBeCloseTo((40_000 + SHIP_RADIUS) / VELOCITY + RAMP / 2, 3);
    expect(at(30)).toBeCloseTo(200, 3);
  });

  it('射程和射程公式一致', () => {
    expect(run({ distance: REACH - 1 }).at(30)).toBeCloseTo(200, 3);
    expect(run({ distance: REACH + 1 }).at(30)).toBe(0);
  });

  it('飞行时间不是整秒时，多飞的一秒按概率计入', () => {
    const weapon = { ...missile, flight: { ...missile.flight!, seconds: 9.4, chance: 0.4 } };
    expect(run({ distance: REACH - 1, weapon }).at(30)).toBeCloseTo(80, 3);
    expect(run({ distance: REACH - VELOCITY - 1, weapon }).at(30)).toBeCloseTo(200, 3);
  });

  it('正对着冲：命中间隔缩短为 1 − 接近速度 ÷ 导弹速度，贴上后恢复', () => {
    const charge = run({ distance: 40_000, own: [1, 0] });
    expect(charge.at(20)).toBeCloseTo(200 / 0.8, 2);
    expect(charge.at(55)).toBeCloseTo(200, 2);
    const away = run({ distance: 10_000, own: [1, 180] });
    expect(away.at(20)).toBeCloseTo(200 / 1.2, 2);
  });

  it('目标迎面飞来，实际射程更远；逃得比导弹快就打不到', () => {
    expect(run({ distance: REACH + 5000, target: [1000, 180] }).at(12)).toBeGreaterThan(200);
    expect(run({ distance: 10_000, target: [6000, 0] }).at(59)).toBe(0);
  });

  it('90° 是绕着飞，距离不变', () => {
    expect(run({ distance: 20_000, own: [1, 90], target: [1000, -90] }).at(50)).toBeCloseTo(200, 1);
  });

  it('累计伤害只算已经命中的轮数', () => {
    const { at } = run({ distance: 40_000, own: [1, 0], metric: 'damage' });
    expect(at(8)).toBe(0);
    expect(at(8.3)).toBeCloseTo(1000, 3);
    expect(at(12.3)).toBeCloseTo(2000, 3);
  });

  it('炮台按开火时的距离计算，越近越高', () => {
    const { at } = run({ distance: 30_000, own: [1, 0], weapon: gun });
    expect(at(1)).toBeLessThan(5);
    expect(at(12)).toBeGreaterThan(at(1));
    expect(at(40)).toBeGreaterThan(200);
  });

  it('突破舱从命中一秒后开始，持续时间到了就停', () => {
    const pod: CombatWeapon = {
      ...missile,
      kind: 'breacher',
      volley: [0, 0, 0, 0],
      breach: { absolute: 200, relative: 1, seconds: 3 },
    };
    const { first, at } = run({ distance: 20_000, weapon: pod });
    expect(first).toBeCloseTo((20_000 + SHIP_RADIUS) / VELOCITY + RAMP / 2 + 1, 3);
    expect(at(first! + 2.9)).toBeCloseTo(200, 3);
    expect(at(first! + 3.1)).toBe(0);
  });

  it('关闭时和原来一样：从 0 秒开始，不看移动', () => {
    const { first, at } = run({ distance: 40_000, own: [1, 0], approach: false });
    expect(first).toBe(0);
    expect(at(20)).toBeCloseTo(200, 6);
  });

  it('没设起始距离时从够得着又锁得住的最远处开始', () => {
    expect(approachStart(ship(missile))).toBe(48_000);
    expect(approachStart({ ...ship(missile), lockRange: 30_500 })).toBe(30_000);
  });

  it('开关默认关闭，随设置保存', () => {
    expect(parseGraph({})!.options).not.toHaveProperty('approach');
    expect(parseGraph({ options: { approach: true } })!.options.approach).toBe(true);
    expect(parseGraph({ options: { approach: 'yes' } })!.options).not.toHaveProperty('approach');
  });
});
