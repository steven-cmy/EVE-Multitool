// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, post_load, type Fit } from '@eveshipfit/dogma-engine';
import { computeFit } from '../engine/compute';
import { initEngineFromBytes, plainMutations } from '../engine/esf';
import { hasDroneMutation, normalizeEft } from '../importDetect';
import { buildFittingXml, parseFittingXml, xmlSlots } from '../formats';
import { NO_EXPORT_DETAILS } from '../exportDetails';

/** 对照 PyFa 复核时发现的问题；期望值来自 SDE（属性上限、效果作用对象） */

const root = process.cwd();

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde/dist/sde.dat'))),
  );
});

type State = Fit['items'][number]['state'];

/** states：物品名次 → 状态，其余保持默认 */
const statsOf = (eft: string, states: Record<number, State> = {}) => {
  const fit = post_load({ ...load_eft(eft), character: { skills: {} } });
  const items = fit.items.map((item, index) => ({ ...item, state: states[index] ?? item.state }));
  return computeFit({ ...fit, items }, {}).stats;
};

describe('只作用于目标的模块', () => {
  it('远程感应增强器开启时不改变自己的扫描强度', () => {
    const eft = '[Drake, a]\n\n\nRemote Sensor Booster II, ECCM Script\n';
    expect(statsOf(eft, { 0: 'active' }).scanStrength).toBe(
      statsOf(eft, { 0: 'online' }).scanStrength,
    );
  });

  it('侵噬链接开启时仍然加强自己的扫描强度', () => {
    const eft = '[Drake, a]\n\nEntosis Link II\n';
    expect(statsOf(eft, { 0: 'active' }).scanStrength).toBeGreaterThan(
      statsOf(eft, { 0: 'online' }).scanStrength,
    );
  });
});

describe('重算后的属性不超过 SDE 的上限', () => {
  it('一门离线、一门在线的极化武器：共振值最多为 1（抗性 0%）', () => {
    const gun = 'Polarized Neutron Blaster Cannon';
    const stats = statsOf(`[Vindicator, a]\n\n${gun}\n${gun}\n`, { 0: 'offline', 1: 'online' });
    for (const layer of ['shield', 'armor'] as const) {
      for (const value of Object.values(stats.resonance[layer])) {
        expect(value).toBeCloseTo(1, 6);
      }
    }
  });

  it('装侵噬链接时速度最多 4000 m/s，带离线扩充货柜舱时也一样', () => {
    const eft =
      '[Stiletto, a]\nExpanded Cargohold II\n\n5MN Microwarpdrive II\n\nEntosis Link II\n';
    const fit = post_load({ ...load_eft(eft), character: { skills: { 3449: 5, 3452: 5 } } });
    const states: State[] = ['offline', 'overload', 'active'];
    const items = fit.items.map((item, index) => ({ ...item, state: states[index]! }));
    expect(computeFit({ ...fit, items }, {}).stats.maxSpeed).toBe(4000);
  });
});

const MUTATED = `[Drake, a]
Ballistic Control System II [1]

[1] Ballistic Control System II
  Unstable Ballistic Control System Mutaplasmid
  cpu 38, missileDamageMultiplierBonus 1.11, speedMultiplier 0.89
`;
const ROLLS = { 50: 38, 204: 0.89, 213: 1.11 };

describe('突变属性不丢失', () => {
  it('导入结果经过 JSON 克隆后突变属性还在，并参与计算', () => {
    const fit = plainMutations(post_load({ ...load_eft(MUTATED), character: { skills: {} } }));
    const cloned = JSON.parse(JSON.stringify(fit)) as Fit;
    expect(cloned.items[0]!.mutation).toEqual({ base: 22291, attributes: ROLLS });
    expect(computeFit(cloned, {}).stats.modules).toMatchObject({ 'low-0': { cpu: 38 } });
  });

  it('XML 带出去的突变能读回来', () => {
    const fit = plainMutations(load_eft(MUTATED));
    const names: Record<number, string> = { 24698: 'Drake', 22291: 'BCS II', 49738: 'Abyssal BCS' };
    const xml = buildFittingXml(fit, 'a', (id) => names[id] ?? String(id), {
      ...NO_EXPORT_DETAILS,
      mutation: () => ({
        base: 22291,
        mutaplasmid: 49741,
        attributes: [
          { name: 'cpu', value: 38 },
          { name: 'speedMultiplier', value: 0.89 },
        ],
      }),
    });
    expect(xmlSlots(parseFittingXml(xml)[0]!).items[0]).toMatchObject({
      typeName: 'Abyssal BCS',
      mutation: {
        base: 'BCS II',
        attributes: [
          { name: 'cpu', value: 38 },
          { name: 'speedMultiplier', value: 0.89 },
        ],
      },
    });
  });

  it('没有突变信息的 XML 装备不带 mutation', () => {
    const xml =
      '<fittings><fitting name="a"><shipType value="Drake"/><hardware slot="low slot 0" type="X"/></fitting></fittings>';
    expect(xmlSlots(parseFittingXml(xml)[0]!).items[0]!.mutation).toBeUndefined();
  });
});

describe('带突变无人机的 PyFa 文本', () => {
  // PyFa 实际导出的写法
  const text = `[Vexor, t]

Damage Control II
Ballistic Control System II [1]

Hammerhead II x5 [2]

[1] Ballistic Control System II
  Unstable Ballistic Control System Mutaplasmid
  cpu 38.0, missileDamageMultiplierBonus 1.1, speedMultiplier 0.895
[2] Hammerhead II
  Exigent Medium Drone Firepower Mutaplasmid
  armorHP 216.0, damageMultiplier 1.92, falloff 3000.0, hp 480.0, maxRange 4200.0, maxVelocity 2016.0, shieldCapacity 120.0, trackingSpeed 0.696
`;

  it('整套能导入：无人机按原版，装备的突变保留', () => {
    expect(hasDroneMutation(text)).toBe(true);
    const fit = plainMutations(load_eft(normalizeEft(text)));
    expect(fit.items.find((item) => item.slot.type === 'drone_bay')).toMatchObject({
      type_id: 2185,
      quantity: 5,
    });
    expect(fit.items.find((item) => item.mutation)?.mutation?.attributes).toMatchObject({ 50: 38 });
  });

  it('普通装配不受影响', () => {
    expect(hasDroneMutation(MUTATED)).toBe(false);
    expect(normalizeEft(MUTATED)).toBe(MUTATED);
  });
});
