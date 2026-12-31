import { describe, expect, it } from 'vitest';
import type { FitStats, Threatened } from '@/modules/fitting';
import { type Four, foesOf, report, stageOf } from '../check';
import type { Group, NpcStats, Rat } from '../spawns';
import { placesOf, type Stack } from '../stacks';

const NO: Four = [0, 0, 0, 0];
const flat = (value: number) => ({ em: value, thermal: value, kinetic: value, explosive: value });
const rate = (hp: number) => ({ hp, ehp: hp });
interface Fit {
  hp?: [number, number, number];
  shield?: number;
  armor?: number;
  passive?: number;
  resonance?: Partial<FitStats['resonance']>;
  depletesIn?: number;
}
/** 三层各 1000，没有抗性 */
const fit = ({ hp = [1000, 1000, 1000], resonance, ...more }: Fit = {}) =>
  ({
    shieldHp: hp[0],
    armorHp: hp[1],
    hullHp: hp[2],
    resonance: { shield: flat(1), armor: flat(1), hull: flat(1), ...resonance },
    repairs: {
      shield: rate(more.shield ?? 0),
      armor: rate(more.armor ?? 0),
      hull: rate(0),
      passiveShield: rate(more.passive ?? 0),
    },
    capacitor: { stable: 40, depletesIn: more.depletesIn ?? -1 },
    maxSpeed: 1000,
    signatureRadius: 100,
    maxTargetRange: 50000,
    scanResolution: 300,
    scanStrength: 20,
    sensorType: 'radar',
  }) as unknown as FitStats;
const calm = (more: Partial<Threatened> = {}): Threatened => ({
  warpStatus: 0,
  resistances: {},
  ...more,
});
const npc = (more: Partial<NpcStats>) => ({ hp: [1, 1, 1], ...more }) as unknown as NpcStats;
const gun = (shot: Four, cycle = 1000, reach = 1e6) =>
  npc({ gun: { range: [reach, 0], shot: [...shot], cycle } });
const rat = (forms: NpcStats[], count = 1, more: Partial<Rat> = {}): Rat => ({
  kinds: forms.map((stats, id) => ({ id, forms: [{ id, stats }] })),
  count: [count, count],
  more: false,
  friend: false,
  drops: [],
  ...more,
});
let id = 0;
const group = (rats: Rat[], more: Partial<Group> = {}): Group => ({
  id: id++,
  room: 0,
  wave: 0,
  later: false,
  auto: false,
  maybe: false,
  checked: true,
  things: [],
  sentries: false,
  away: [0, 0],
  rats,
  ...more,
});
const none = { turrets: false, launchers: false, microwarp: false };
const check = (
  groups: Group[],
  stats: FitStats,
  { threat = calm(), weapons = none, stack = [0] as Stack, delay = 0 } = {},
) => report(stageOf(placesOf(groups)[0]!, stack, []), { stats, threat }, weapons, delay);

describe('维修和伤害', () => {
  it('每秒修 200，一半电磁一半热能，装甲抗性 80% 和 60%：有效维修 667', () => {
    const { defence, shares, tank } = check(
      [group([rat([gun([250, 250, 0, 0])])])],
      fit({
        armor: 200,
        resonance: { armor: { em: 0.2, thermal: 0.4, kinetic: 1, explosive: 1 } },
      }),
    );
    expect(shares).toEqual([0.5, 0.5, 0, 0]);
    expect(defence.effective).toBeCloseTo(666.67, 1);
    expect(defence.raw).toBe(200);
    expect(defence.layer).toBe('armor');
    expect(tank).toBe('armor');
  });

  it('余量不到 20% 是黄的，扛不住是红的并写多少秒会爆', () => {
    const by = (dps: number) => check([group([rat([gun([dps, 0, 0, 0])])])], fit({ armor: 100 }));
    expect(by(50).verdict).toBe('hold');
    expect(by(90)).toMatchObject({ verdict: 'thin', reasons: ['margin'] });
    const fail = by(200);
    expect(fail).toMatchObject({ verdict: 'fail', reasons: ['dps'] });
    // 护盾 1000/200，装甲 1000/(200−100)，结构 1000/200
    expect(fail.defence.lasts).toBeCloseTo(20, 6);
  });

  it('自然回充按剩余护盾变化，峰值扛得住就扛得住', () => {
    const by = (dps: number) =>
      check([group([rat([gun([dps, 0, 0, 0])])])], fit({ passive: 100 })).defence;
    expect(by(100).lasts).toBe(Infinity);
    expect(by(110).layer).toBe('shield');
    // 比不回充久得多
    expect(by(110).lasts).toBeGreaterThan(3000 / 110 + 20);
  });

  it('正好打最弱的抗性时写出来', () => {
    const weak = { shield: { em: 1, thermal: 0.8, kinetic: 0.6, explosive: 0.5 } };
    const by = (shot: Four) =>
      check([group([rat([gun(shot)])])], fit({ shield: 50, resonance: weak })).aimed;
    expect(by([10, 10, 0, 0])).toEqual(['em']);
    expect(by([0, 10, 10, 0])).toEqual([]);
  });

  it('随机出的按最高的一种算；友方不算；数量不知道的标没算全', () => {
    const found = foesOf(
      [
        group([
          rat([gun([10, 0, 0, 0]), gun([0, 30, 0, 0])], 2),
          rat([gun([999, 0, 0, 0])], 1, { friend: true }),
        ]),
      ],
      [],
    );
    expect(found.dps).toEqual([0, 60, 0, 0]);
    expect(found.partial).toBe(false);
    const unknown = rat([gun([10, 0, 0, 0])], 1, { count: undefined });
    expect(foesOf([group([unknown])], [])).toMatchObject({ dps: NO, partial: true });
  });
});

describe('第一轮', () => {
  it('从护盾扣起，剩下的按下一层的抗性继续扣；贴脸和落点分开', () => {
    const stats = fit({
      armor: 1e6,
      resonance: { shield: flat(0.5), armor: flat(0.2) },
    });
    // 打掉 1000 护盾用去 2000，剩 1000 打在装甲上是 200
    const { guns, reasons } = check(
      [group([rat([gun([3000, 0, 0, 0], 1000, 28_000)])], { away: [30_000, 30_000] })],
      stats,
    );
    expect(guns.close).toMatchObject({ pierced: ['shield'], dead: false });
    expect(guns.close!.left[1]).toBeCloseTo(0.8, 6);
    expect(guns.landing).toBeUndefined();
    expect(reasons).toEqual([]);
  });

  it('打穿主要防御层是黄的，会被秒是红的', () => {
    const by = (shot: number) =>
      check([group([rat([gun([shot, 0, 0, 0], 1e9)])])], fit({ shield: 10 }));
    expect(by(900).verdict).toBe('hold');
    expect(by(1500)).toMatchObject({ verdict: 'thin', reasons: ['pierce'] });
    expect(by(3000)).toMatchObject({ verdict: 'fail', reasons: ['volley'] });
  });

  it('分不清靠哪层扛时，打穿一层不下结论', () => {
    const groups = [group([rat([gun([1500, 0, 0, 0], 1e9)])])];
    expect(check(groups, fit({ passive: 1 }))).toMatchObject({ verdict: 'hold', tank: undefined });
    expect(check(groups, fit({ passive: 1, hp: [1000, 100, 100] })).tank).toBe('shield');
  });

  it('同一群的同种导弹合成一批，写几秒到；够不到的不算，不并进炮', () => {
    const missile = (range: number, shot: number, type = 1) =>
      npc({ missile: { type, range, shot: [shot, 0, 0, 0], cycle: 1e9, speed: 4000 } });
    const { guns, missiles, reasons, verdict } = check(
      [
        group([rat([missile(40_000, 149)], 2), rat([missile(5000, 50, 2)], 9)], {
          away: [22_000, 22_000],
        }),
        group([rat([missile(40_000, 1200)])], { away: [10_000, 10_000] }),
      ],
      fit({ shield: 10 }),
    );
    expect(guns.close).toBeUndefined();
    expect(missiles.map(({ damage, pierces, time }) => [time, damage[0], pierces])).toEqual([
      [2.5, 1200, true],
      [5.5, 298, false],
    ]);
    expect(reasons).toEqual(['missile']);
    expect(verdict).toBe('thin');
  });

  it('叠加时先到的几波按每秒伤害扣一阵，再加最后一波的第一轮', () => {
    const groups = [
      group([rat([gun([100, 0, 0, 0])])], { wave: 1 }),
      group([rat([gun([500, 0, 0, 0], 1e9)])], { wave: 2 }),
    ];
    const by = (delay: number) =>
      check(groups, fit({ shield: 60, hp: [1000, 1000, 1000] }), { stack: [1, 2], delay });
    expect(by(0).guns.close!.left[0]).toBeCloseTo(0.5, 6);
    // 5 秒里每秒净掉 40
    expect(by(5).guns.close!.left[0]).toBeCloseTo(0.3, 6);
    expect(by(5).waited).toBe(true);
    // 单独看第 2 波是满血
    expect(check(groups, fit({ shield: 60 }), { stack: [2], delay: 5 }).guns.close!.left[0]).toBe(
      0.5,
    );
  });
});

describe('毁电和电子战', () => {
  it('毁电量乘几率，几只算几条', () => {
    const { neuts } = foesOf(
      [
        group([
          rat([npc({ abilities: { neut: { strength: [450], cycle: 10_000, chance: 0.25 } } })], 3),
        ]),
      ],
      [],
    );
    expect(neuts).toEqual([{ amount: 112.5, cycle: 10_000, count: 3 }]);
  });

  it('没电以后扛不住是黄的', () => {
    const stats = fit({ armor: 100, depletesIn: 200 });
    const { repairs, resonance } = fit();
    const found = check([group([rat([gun([50, 0, 0, 0])])])], stats, {
      threat: calm({ powerless: { repairs, resonance } }),
    });
    expect(found).toMatchObject({ verdict: 'thin', reasons: ['capacitor'] });
    expect(found.capacitor).toEqual({ stable: false, percent: 40, seconds: 200 });
    expect(found.powerless!.lasts).toBeCloseTo(60, 6);
  });

  const with_ = (abilities: NpcStats['abilities'], count = 1) => [
    group([rat([npc({ abilities })], count)]),
  ];
  it('扰频和扰断合起来对跃迁稳定：加够稳定器就还能跳', () => {
    const groups = with_({ scram: { strength: [2] }, disrupt: { strength: [1] } });
    const by = (warpStatus: number) =>
      check(groups, fit(), {
        threat: calm({ warpStatus }),
        weapons: { ...none, microwarp: true },
      }).effects;
    expect(by(0)).toEqual([
      { code: 'scram', chance: undefined, stuck: true, microwarp: true },
      { code: 'disrupt', chance: undefined, stuck: true },
    ]);
    expect(by(-2)[0]!.stuck).toBe(true);
    expect(by(-3)[0]!.stuck).toBe(false);
  });

  it('网子叠加递减；写了抗性属性的才算抗性；几率不到 1 的写出来', () => {
    const web = (more: object) =>
      check(with_({ web: { strength: [-50], ...more } }, 2), fit(), {
        threat: calm({ resistances: { 2115: 0.5 } }),
      }).effects[0]!;
    const second = Math.exp(-((1 / 2.67) ** 2));
    expect(web({}).ship![0]!.to).toBeCloseTo(1000 * 0.5 * (1 - 0.5 * second), 6);
    expect(web({ resist: 2115 }).ship![0]!.to).toBeCloseTo(1000 * 0.75 * (1 - 0.25 * second), 6);
    expect(web({ chance: 0.25 }).chance).toBe(0.25);
    expect(web({}).chance).toBeUndefined();
  });

  it('跟踪干扰只写给有炮台的船；ECM 按这艘船的感应强度', () => {
    const groups = with_({
      track: { strength: [0, -20, -20] },
      ecm: { strength: [0, 0, 0, 5] },
    });
    expect(check(groups, fit()).effects).toEqual([
      { code: 'ecm', chance: undefined, jammed: 0.25 },
    ]);
    const armed = check(groups, fit(), { weapons: { ...none, turrets: true } }).effects;
    expect(armed[0]!.weapon!.map(({ what }) => what)).toEqual(['optimal', 'falloff']);
  });
});
