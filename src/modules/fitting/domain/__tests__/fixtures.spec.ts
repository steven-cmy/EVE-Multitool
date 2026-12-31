import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  applyActiveDrones,
  applyBoosterSideEffects,
  buildFitFromEft,
  calculateFit,
  initEngineFromBytes,
  readStats,
  removeBoosters,
  resetDroneStates,
  type EsfConditions,
} from '../engine/esf';

const root = process.cwd();
const fixturesDir = join(root, 'src/modules/fitting/domain/__tests__/fixtures');
const engineDir = join(root, 'node_modules/@eveshipfit/dogma-engine');
const sdeDir = join(root, 'node_modules/@eveshipfit/sde/dist');

interface Meta {
  id: string;
  ship: { name: string; typeID: number };
  skills: { preset: string; levels: Record<string, number> };
  conditions: {
    damagePattern: { em: number; thermal: number; kinetic?: number; explosive?: number };
    activeDrones: { typeID: number; count: number }[] | null;
    boosterSideEffects: number[];
    reactiveArmorHardenerSimulated: unknown;
  };
  status: string;
  engineReference?: { values: Record<string, number> };
}

const READY = [
  '01-vargur-rdf',
  '02-hawk-missile',
  '03-ishtar-drones',
  '04-loki-command',
  '05-khizriel-turret',
];

const itemIds = JSON.parse(
  readFileSync(join(fixturesDir, 'item-ids.json'), 'utf8'),
) as Record<string, number>;

let skills: Record<number, number> = {};

beforeAll(async () => {
  const wasm = new Uint8Array(readFileSync(join(engineDir, 'esf_dogma_engine_bg.wasm')));
  const sde = new Uint8Array(readFileSync(join(sdeDir, 'sde.dat')));
  await initEngineFromBytes(wasm, sde);

  const ids = JSON.parse(readFileSync(join(fixturesDir, 'all-skills.json'), 'utf8')) as number[];
  skills = Object.fromEntries(ids.map((id) => [id, 5]));
});

const readMeta = (dir: string): Meta =>
  JSON.parse(readFileSync(join(fixturesDir, dir, 'meta.json'), 'utf8')) as Meta;

const readEft = (dir: string): string =>
  readFileSync(join(fixturesDir, dir, 'fit.eft'), 'utf8');

const readEfs = (dir: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(fixturesDir, dir, 'efs.json'), 'utf8')) as Record<string, unknown>;

const close = (actual: number, expected: number, relative = 1e-4): boolean => {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    return false;
  }
  const diff = Math.abs(actual - expected);
  if (expected === 0) {
    return diff === 0;
  }
  return diff / Math.abs(expected) <= relative;
};

const near = (actual: number, expected: number, absolute = 2e-6): boolean =>
  Math.abs(actual - expected) <= absolute;

interface Mismatch {
  field: string;
  actual: number;
  expected: number;
}

const compare = (
  dir: string,
  meta: Meta,
  efs: Record<string, unknown>,
  stats: ReturnType<typeof readStats>,
): Mismatch[] => {
  const mismatches: Mismatch[] = [];
  const check = (field: string, actual: number, expected: number) => {
    if (!close(actual, expected)) {
      mismatches.push({ field, actual, expected });
    }
  };

  const hp = efs.hp as { shield: number; armor: number; hull: number };
  check('hp.shield', stats.shieldHp, hp.shield);
  check('hp.armor', stats.armorHp, hp.armor);
  check('hp.hull', stats.hullHp, hp.hull);

  const ehp = efs.ehp as { shield: number; armor: number; hull: number };
  check('ehp.shield', stats.ehp.shield, ehp.shield);
  check('ehp.armor', stats.ehp.armor, ehp.armor);
  check('ehp.hull', stats.ehp.hull, ehp.hull);

  const resonance = efs.resonance as {
    shield: Record<string, number>;
    armor: Record<string, number>;
    hull: Record<string, number>;
  };
  for (const layer of ['shield', 'armor', 'hull'] as const) {
    const key = { em: 'em', thermal: 'therm', kinetic: 'kin', explosive: 'exp' } as const;
    for (const damage of ['em', 'thermal', 'kinetic', 'explosive'] as const) {
      const actual = stats.resonance[layer][damage] ?? 0;
      if (!near(actual, resonance[layer][key[damage]]!)) {
        mismatches.push({
          field: `resonance.${layer}.${damage}`,
          actual,
          expected: resonance[layer][key[damage]]!,
        });
      }
    }
  }

  const numeric: [string, number, number][] = [
    ['maxSpeed', stats.maxSpeed, efs.maxSpeed as number],
    ['signatureRadius', stats.signatureRadius, efs.signatureRadius as number],
    ['maxTargetRange', stats.maxTargetRange, efs.maxTargetRange as number],
    ['scanRes', stats.scanResolution, efs.scanRes as number],
    ['scanStrength', stats.scanStrength, efs.scanStrength as number],
    ['maxTargets', stats.maxTargets, efs.maxTargets as number],
    ['mass', stats.mass, efs.mass as number],
    ['shipinertia', stats.inertia, efs.shipinertia as number],
    ['alignTime', stats.alignTime, efs.alignTime as number],
    ['capacitorCapacity', stats.capacitor.capacity, efs.capacitorCapacity as number],
    ['rechargeRate', stats.capacitor.rechargeRate, efs.rechargeRate as number],
    ['capRecharge', stats.capacitor.recharge, efs.capRecharge as number],
    ['highSlots', stats.slots.high, efs.highSlots as number],
    ['midSlots', stats.slots.mid, efs.midSlots as number],
    ['lowSlots', stats.slots.low, efs.lowSlots as number],
    ['rigSlots', stats.slots.rig, efs.rigSlots as number],
    ['turretSlots', stats.slots.turret, efs.turretSlots as number],
    ['launcherSlots', stats.slots.launcher, efs.launcherSlots as number],
    ['powerOutput', stats.powerOutput, efs.powerOutput as number],
    ['cpuOutput', stats.cpuOutput, efs.cpuOutput as number],
    ['weaponDPS', stats.weaponDps, efs.weaponDPS as number],
    ['weaponVolley', stats.weaponVolley, efs.weaponVolley as number],
    ['droneDPS', stats.droneDps, efs.droneDPS as number],
  ];

  for (const [field, actual, expected] of numeric) {
    check(field, actual, expected);
  }

  // 电容稳定/耗尽与维修速度：以 engineReference 为准（C 节决定 9）
  const reference = meta.engineReference?.values;
  if (reference) {
    if (reference.capacitorStablePercentage !== undefined) {
      // stable 是百分比 0～100，depletesIn 是秒；-1 表示稳定
      if (
        !close(stats.capacitor.stable, reference.capacitorStablePercentage, 1e-4) &&
        !(reference.capacitorDepletesIn === -1 && stats.capacitor.stable > 99.9)
      ) {
        mismatches.push({
          field: 'capacitorStablePercentage',
          actual: stats.capacitor.stable,
          expected: reference.capacitorStablePercentage,
        });
      }
    }
    if (typeof reference.capacitorDepletesIn === 'number' && reference.capacitorDepletesIn > 0) {
      check('capacitorDepletesIn', stats.capacitor.depletesIn, reference.capacitorDepletesIn);
    }
    if (typeof reference.armorEffectiveRepairRate === 'number') {
      check(
        'armorEffectiveRepairRate',
        stats.repairs.armorEffectiveRepairRate,
        reference.armorEffectiveRepairRate,
      );
    }
    if (typeof reference.shieldEffectiveRepairRate === 'number') {
      check(
        'shieldEffectiveRepairRate',
        stats.repairs.shieldEffectiveRepairRate,
        reference.shieldEffectiveRepairRate,
      );
    }
  }

  return mismatches;
};

describe('dogma-engine 与 pyfa EFS 对照', () => {
  // capUsed：pyfa 的“平均电容用量”与引擎的 capacitorPeakLoad 语义不同
  // （Vargur 66.475 vs 121.217，Ishtar/Khizriel 两者一致）。
  // Steven 2026-11-28 决定：以引擎为准，界面显示引擎值，这里不再和 pyfa 比较。

  it.each(READY)('%s', (dir) => {
    const meta = readMeta(dir);
    const efs = readEfs(dir);
    const conditions: EsfConditions = {
      damageProfile: {
        em: meta.conditions.damagePattern.em,
        thermal: meta.conditions.damagePattern.thermal,
        kinetic: meta.conditions.damagePattern.kinetic ?? 0,
        explosive: meta.conditions.damagePattern.explosive ?? 0,
      },
      reactiveHardener: 'damage_profile',
    };

    let fit = buildFitFromEft(readEft(dir), skills, conditions);
    fit = resetDroneStates(fit);

    // Ishtar 的增效剂当时不生效（引擎对 offline 的增效剂仍会加成，所以直接移除）
    if (meta.conditions.boosterSideEffects.length === 0) {
      fit = removeBoosters(fit, [itemIds['Synth Mindflood Booster']!]);
    }

    const boosters = meta.conditions.boosterSideEffects;
    if (boosters.length > 0) {
      fit = applyBoosterSideEffects(fit, [
        { typeID: itemIds['Strong Exile Booster']!, effects: boosters },
      ]);
    }

    const drones = meta.conditions.activeDrones ?? [];
    if (drones.length > 0) {
      fit = applyActiveDrones(fit, drones.map((drone) => ({ ...drone })));
    }

    const calculation = calculateFit(fit);
    const stats = readStats(calculation);
    const mismatches = compare(dir, meta, efs, stats);

    expect(
      mismatches,
      `${dir}: ${mismatches.length} 个字段不一致\n${JSON.stringify(mismatches.slice(0, 12), null, 2)}`,
    ).toEqual([]);
  });
});
