import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { load_eft, post_load, type Fit } from '@eveshipfit/dogma-engine';
import { capacitorDrains } from '../engine/capacitorSimulation';
import { computeFit } from '../engine/compute';
import { calculateFit, initEngineFromBytes } from '../engine/esf';

const root = process.cwd();
let skills: Record<number, number> = {};
beforeAll(async () => {
  const bytes = (file: string) =>
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit', file)));
  await initEngineFromBytes(
    bytes('dogma-engine/esf_dogma_engine_bg.wasm'),
    bytes('sde/dist/sde.dat'),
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

const ARMOR = `[Vexor, armor]
Medium Armor Repairer II
Multispectrum Energized Membrane II
Damage Control II

Large Compact Pb-Acid Cap Battery
Cap Recharger II

Medium Energy Neutralizer II
`;
const SHIELD = `[Caracal, shield]
Damage Control II

Medium Shield Booster II
Multispectrum Shield Hardener II
Cap Recharger II
`;
const damageProfile = { em: 0.5, thermal: 0.5, kinetic: 0, explosive: 0 };

it('没有怪毁电时，数值和不检查时一模一样', () => {
  for (const eft of [ARMOR, SHIELD]) {
    const plain = computeFit(load(eft), { damageProfile });
    const checked = computeFit(load(eft), { damageProfile, threat: { neuts: [] } });
    expect(plain.threat).toBeUndefined();
    expect(checked.stats).toEqual(plain.stats);
  }
});

it('一条毁电，和一个同样耗电的模块算出来的一样', () => {
  const fit = load(ARMOR);
  const isNeut = ({ slot }: Fit['items'][number]) => slot.type === 'high';
  const only = { ...fit, items: fit.items.filter(isNeut) };
  const [drain] = capacitorDrains(only, calculateFit(only, { validate: false }));
  expect(drain!.need).toBeGreaterThan(0);
  const off = {
    ...fit,
    items: fit.items.map((item) => (isNeut(item) ? { ...item, state: 'online' as const } : item)),
  };
  // 电容电池带毁电抗性：毁掉的先打折
  const resistance = computeFit(off, { threat: { neuts: [] } }).threat!.resistances[2045]!;
  expect(resistance).toBeLessThan(1);
  const module = computeFit(fit).stats.capacitor;
  const neut = computeFit(off, {
    threat: { neuts: [{ amount: drain!.need / resistance, cycle: drain!.cycle, count: 1 }] },
  }).stats.capacitor;
  expect(neut.depletesIn).toBeCloseTo(module.depletesIn, 6);
  expect(neut.stable).toBeCloseTo(module.stable, 6);
  expect(computeFit(off).stats.capacitor).not.toEqual(neut);
});

it('没电以后主动维修停下，要用电的抗性也没有了；自然回充还在', () => {
  const threat = { neuts: [{ amount: 500, cycle: 5000, count: 5 }] };
  const { stats, threat: found } = computeFit(load(SHIELD), { damageProfile, threat });
  expect(stats.capacitor.depletesIn).toBeGreaterThan(0);
  expect(stats.repairs.shield.hp).toBeGreaterThan(0);
  const { repairs, resonance } = found!.powerless!;
  expect(repairs.shield.hp).toBe(0);
  expect(repairs.passiveShield.hp).toBeCloseTo(stats.repairs.passiveShield.hp, 6);
  expect(resonance.shield.em).toBeGreaterThan(stats.resonance.shield.em!);
  // 被动的损伤控制还在
  expect(resonance.hull.em).toBeCloseTo(stats.resonance.hull.em!, 6);
});

it('跃迁稳定器写进跃迁干扰状态', () => {
  const status = (eft: string) =>
    computeFit(load(eft), { threat: { neuts: [] } }).threat!.warpStatus;
  expect(status(SHIELD)).toBe(0);
  expect(status(SHIELD.replace('Damage Control II', 'Warp Core Stabilizer II'))).toBeLessThan(0);
});
