import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, post_load, type Fit } from '@eveshipfit/dogma-engine';
import { computeFit } from '../engine/compute';
import { applyIncoming } from '../engine/incoming';
import { initEngineFromBytes } from '../engine/esf';
import { normalizeEft } from '../importDetect';
import { droneStacks, fighterStacks, normalizeBays } from '../model';

const root = process.cwd();
const engineDir = join(root, 'node_modules/@eveshipfit/dogma-engine');
const sdeDir = join(root, 'node_modules/@eveshipfit/sde/dist');

let skills: Record<number, number> = {};

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(readFileSync(join(engineDir, 'esf_dogma_engine_bg.wasm'))),
    new Uint8Array(readFileSync(join(sdeDir, 'sde.dat'))),
  );
  const ids = JSON.parse(
    readFileSync(
      join(root, 'src/modules/fitting/domain/__tests__/fixtures/all-skills.json'),
      'utf8',
    ),
  ) as number[];
  skills = Object.fromEntries(ids.map((id) => [id, 5]));
});

const load = (eft: string): Fit => post_load({ ...load_eft(eft), character: { skills } });
const requestAll = (stacks: { typeID: number; quantity: number }[]) =>
  stacks.map((stack) => ({ typeID: stack.typeID, count: stack.quantity }));

describe('computeFit 舰载机', () => {
  const thanatos = () => load('[Thanatos, test]\n\nFighter Support Unit I\n\nTemplar II x27\n');

  it('每个发射管放一个中队，不是一架', () => {
    const { fit } = normalizeBays(thanatos());
    const [stack] = fighterStacks(fit);
    expect(stack!.quantity).toBe(27);

    const one = computeFit(fit, { fighters: [{ typeID: stack!.typeID, count: 1 }] });
    const squadron = one.limits.squadronSize[stack!.typeID]!;
    expect(squadron).toBeGreaterThan(1);
    const full = computeFit(fit, { fighters: [{ typeID: stack!.typeID, count: squadron }] });
    expect(full.stats.fighterDps).toBeCloseTo(one.stats.fighterDps * squadron, 3);

    // 全部请求放出时按发射管数量裁剪，且引擎不报超限
    const all = computeFit(fit, { fighters: requestAll([stack!]) });
    expect(all.stats.fighterDps).toBeCloseTo(
      one.stats.fighterDps *
        Math.min(27, squadron * Math.min(all.limits.tubes, all.limits.classTubes.light!)),
      3,
    );
    expect(all.violations).toEqual([]);
  });

  it('舰载机刚好全部放进发射管时，直接用 post_load 的结果也算得一样', () => {
    const settled = thanatos();
    const source = {
      ...settled,
      items: settled.items.filter((item) => item.slot.type !== 'fighter_bay'),
    };
    expect(source.items.some((item) => item.slot.type === 'fighter_tube')).toBe(true);
    const [stack] = fighterStacks(normalizeBays(source).fit);
    const fighters = requestAll([stack!]);
    const direct = computeFit(source, { fighters });
    expect(direct.limits.squadronSize[stack!.typeID]).toBeGreaterThan(1);
    expect(direct.stats.fighterDps).toBeCloseTo(
      computeFit(normalizeBays(source).fit, { fighters }).stats.fighterDps,
      6,
    );
    expect(computeFit(source).stats.fighterDps).toBe(0);
  });

  it('导入后的放出数量算出和引擎导入结果相同的 DPS', () => {
    const imported = thanatos();
    const { fit, launched } = normalizeBays(imported);
    expect(Object.values(launched)[0]).toBeGreaterThan(0);
    const result = computeFit(fit, {
      fighters: Object.entries(launched).map(([id, count]) => ({ typeID: Number(id), count })),
    });
    const [typeID, count] = Object.entries(launched)[0]!;
    const single = computeFit(fit, { fighters: [{ typeID: Number(typeID), count: 1 }] });
    expect(result.stats.fighterDps).toBeCloseTo(single.stats.fighterDps * count, 3);
  });
});

describe('computeFit 无人机', () => {
  it('最多放出 5 架，超出的请求被裁掉', () => {
    const { fit } = normalizeBays(load('[Dominix, test]\n\nWarrior II x10\n'));
    const result = computeFit(fit, { drones: requestAll(droneStacks(fit)) });
    expect(result.stats.drones.active).toBe(5);
    expect(result.limits.maxDrones).toBe(5);
    expect(result.violations).toEqual([]);
  });

  it('按当前舰船的带宽裁剪：先算小船再算大船不受上一艘影响', () => {
    const rifter = normalizeBays(load('[Rifter, test]\n\nWarrior II x5\n')).fit;
    const dominix = normalizeBays(load('[Dominix, test]\n\nWarrior II x5\n')).fit;
    const request = requestAll(droneStacks(dominix));

    const small = computeFit(rifter, { drones: request });
    expect(small.stats.drones.active).toBe(0);
    const big = computeFit(dominix, { drones: request });
    expect(big.stats.drones.active).toBe(5);
    expect(big.stats.droneDps).toBeGreaterThan(0);
  });
});

describe('EFT 导入', () => {
  it('大写 /OFFLINE（本站导出的写法）能导入', () => {
    const fit = load(normalizeEft('[Rifter, test]\n\nDamage Control II /OFFLINE\n'));
    expect(fit.items[0]!.state).toBe('offline');
  });
});

describe('computeFit 校验详情', () => {
  it('前面有离线装备时仍指向出问题的装备', () => {
    const fit = load(
      '[Rifter, test]\n\nDamage Control II /offline\n\n\n\n\n\nLarge Trimark Armor Pump I\n',
    );
    const result = computeFit(fit);
    const items = result.violations.filter((violation) => violation.target.type === 'item');
    expect(items.length).toBeGreaterThan(0);
    const rig = fit.items.find((item) => item.slot.type === 'rig')!.type_id;
    for (const violation of items) {
      expect(violation.typeID).toBe(rig);
    }
  });
});

describe('computeFit 换弹 DPS', () => {
  it('弹药类武器计入换弹后更低，无人机不受影响', () => {
    const { fit } = normalizeBays(
      load('[Dominix, test]\n\nNeutron Blaster Cannon II, Void L\n\nWarrior II x5\n'),
    );
    const { stats } = computeFit(fit, { drones: requestAll(droneStacks(fit)) });
    expect(stats.withReload.weapon).toBeGreaterThan(0);
    expect(stats.withReload.weapon).toBeLessThan(stats.weaponDps);
    expect(stats.withReload.total).toBeCloseTo(stats.withReload.weapon + stats.droneDps, 3);
  });

  it('舰载机按中队架数汇总', () => {
    const { fit, launched } = normalizeBays(load('[Thanatos, test]\n\nTemplar II x27\n'));
    const { stats } = computeFit(fit, {
      fighters: Object.entries(launched).map(([id, count]) => ({ typeID: Number(id), count })),
    });
    expect(stats.withReload.fighter).toBeGreaterThan(0);
    expect(stats.withReload.fighter).toBeLessThan(stats.fighterDps);
    expect(stats.withReload.total).toBeCloseTo(stats.withReload.fighter, 3);
  });
});

describe('computeFit 增效剂副作用', () => {
  it('打开哪个副作用才生效', () => {
    const fit = load('[Dominix, test]\n\nStrong Blue Pill Booster\n');
    const typeID = fit.items[0]!.type_id;
    const shield = (effects: number[]) =>
      computeFit(fit, { boosterEffects: [{ typeID, effects }] }).stats.shieldHp;
    // 2737 = 护盾容量惩罚
    expect(shield([2737])).toBeLessThan(shield([]));
  });
});

describe('外部指挥加成', () => {
  const target = () => load('[Drake, target]\n\nLarge Shield Extender II\n');
  const booster = () =>
    load_eft('[Claymore, boosts]\n\n\nShield Command Burst II, Shield Extension Charge\n');
  const shield = (fit: Fit) => computeFit(fit).stats.ehp.shield;

  it('由另一套装配提供；离线的指挥脉冲波不算', () => {
    const base = shield(target());
    const boosted = shield(applyIncoming(target(), { fits: [{ fit: booster(), skills }] }));
    expect(boosted).toBeGreaterThan(base * 1.1);
    const offline: Fit = {
      ...booster(),
      items: booster().items.map((item) => ({ ...item, state: 'offline' })),
    };
    expect(shield(applyIncoming(target(), { fits: [{ fit: offline, skills }] }))).toBe(base);
  });

  it('同类加成只取最强的一个', () => {
    const weak = { link: 'shield_extension', strength: 0, mindlink: false };
    const strong = { link: 'shield_all', strength: 5, mindlink: true };
    const best = shield(applyIncoming(target(), { links: [strong] }));
    expect(shield(applyIncoming(target(), { links: [weak, strong] }))).toBe(best);
    expect(shield(applyIncoming(target(), { links: [weak] }))).toBeLessThan(best);
  });
});

describe('没有对应槽位的装备', () => {
  const racks = {
    low: ['Damage Control II', 'Ballistic Control System II', ...Array(2).fill('Co-Processor II')],
    med: Array(5).fill('Large Shield Extender II'),
    high: Array(7).fill('Heavy Assault Missile Launcher II, Scourge Rage Heavy Assault Missile'),
  };
  const loki = (...subsystems: string[]) =>
    load(
      [
        '[Loki, test]',
        racks.low.join('\n'),
        racks.med.join('\n'),
        racks.high.join('\n'),
        'Medium Core Defense Field Extender I',
        subsystems.join('\n'),
      ].join('\n\n'),
    );

  it('缺子系统时，结果和没装这些装备一样；装配本身不变', () => {
    const fit = loki('Loki Core - Dissolution Sequencer');
    const before = JSON.stringify(fit);
    const { stats, violations } = computeFit(fit);
    expect(JSON.stringify(fit)).toBe(before);
    const { high, mid, low } = stats.slots;
    expect(high).toBeLessThan(7);
    const kept: Fit = {
      ...fit,
      items: fit.items.filter(({ slot }) => {
        const limit = { high, medium: mid, low }[slot.type as string];
        return limit === undefined || !('index' in slot) || slot.index < limit;
      }),
    };
    expect(kept.items.length).toBeLessThan(fit.items.length);
    expect(stats).toEqual(computeFit(kept).stats);
    // 槽位不够的警告还在
    expect(
      violations.some(
        ({ rule }) => rule.type === 'slots' && rule.slot === 'high' && rule.used === 7,
      ),
    ).toBe(true);
  });

  it('子系统齐全时照常计入', () => {
    const { stats } = computeFit(
      loki(
        'Loki Core - Dissolution Sequencer',
        'Loki Defensive - Augmented Durability',
        'Loki Offensive - Launcher Efficiency Configuration',
        'Loki Propulsion - Wake Limiter',
      ),
    );
    expect(stats.slots.high).toBe(7);
    expect(stats.weaponDps).toBeGreaterThan(0);
  });
});
