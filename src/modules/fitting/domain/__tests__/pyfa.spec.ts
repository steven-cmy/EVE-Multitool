/**
 * PyFa 对拍：fixtures/pyfa/ 的 cases.json（舰船）和 structures.json（建筑）是 PyFa 在同样条件下算出的结果（生成方法见
 * scripts/pyfa-regression/README.md），这里用界面同一条计算路径（post_load → computeFit）
 * 逐字段比较，相对误差超过万分之一算不一致。
 *
 * 已知的不一致登记在 fixtures/pyfa/known.json（用例 → 字段 → 类别），分两种：
 * 我们还没修的差距，和 PyFa 自己不准、按引擎为准的地方。
 * - 出现没登记的不一致：测试失败（回归，或新问题）。
 * - 登记过的不一致消失了：测试也失败，提醒把这条从 known.json 删掉。
 * 修完一类差距后运行 `PYFA_UPDATE=1 npx vitest run pyfa` 重写 known.json，再看差异是否符合预期。
 * 加 `PYFA_SHOW=<类别>` 会打印该类别的每条不一致（需要 `--silent=false`）。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, post_load } from '@eveshipfit/dogma-engine';
import { computeFit } from '../engine/compute';
import type { FitStats } from '../engine/esf';
import { normalizeBays } from '../model';
import {
  computeCase,
  fixtureDir,
  initPyfaEngine,
  readFixture,
  type PyfaCase,
  type PyfaFixture,
} from './pyfaCase';

type Known = Record<string, Record<string, string>>;

const knownPath = join(fixtureDir, 'known.json');
const fixture = readFixture('cases.json');
const structures = readFixture('structures.json');
const boosts = readFixture('boosts.json');
const environments = readFixture('environments.json');
const known: Known = existsSync(knownPath)
  ? (JSON.parse(readFileSync(knownPath, 'utf8')) as Known)
  : {};

beforeAll(initPyfaEngine);

/** PyFa 字段 → 我们的结果 */
function actual(stats: FitStats, field: string): number | boolean {
  const stable = stats.capacitor.depletesIn < 0;
  const values: Record<string, number | boolean> = {
    'hp.shield': stats.shieldHp,
    'hp.armor': stats.armorHp,
    'hp.hull': stats.hullHp,
    'ehp.shield': stats.ehp.shield,
    'ehp.armor': stats.ehp.armor,
    'ehp.hull': stats.ehp.hull,
    maxSpeed: stats.maxSpeed,
    signatureRadius: stats.signatureRadius,
    maxTargetRange: stats.maxTargetRange,
    scanResolution: stats.scanResolution,
    scanStrength: stats.scanStrength,
    maxTargets: stats.maxTargets,
    mass: stats.mass,
    agility: stats.inertia,
    alignTime: stats.alignTime,
    warpSpeed: stats.navigation.warpSpeed,
    capacitorCapacity: stats.capacitor.capacity,
    rechargeRate: stats.capacitor.rechargeRate,
    capStable: stable,
    capState: stable ? stats.capacitor.stable : stats.capacitor.depletesIn,
    cpuOutput: stats.cpuOutput,
    powerOutput: stats.powerOutput,
    cpuUsed: stats.cpuUsed,
    powerUsed: stats.powerUsed,
    calibrationUsed: stats.calibrationUsed,
    droneBandwidth: stats.drones.bandwidth,
    droneBay: stats.drones.bayCapacity,
    weaponDps: stats.weaponDps,
    weaponDpsReload: stats.withReload.weapon,
    weaponVolley: stats.weaponVolley,
    droneDps: stats.droneDps + stats.fighterDps,
    'rep.shield': stats.repairs.shield.hp,
    'rep.armor': stats.repairs.armor.hp,
    'rep.hull': stats.repairs.hull.hp,
    'erep.shield': stats.repairs.shield.ehp,
    'erep.armor': stats.repairs.armor.ehp,
    'erep.hull': stats.repairs.hull.ehp,
    passiveShield: stats.repairs.passiveShield.hp,
  };
  const match = /^res\.(shield|armor|hull)\.(em|thermal|kinetic|explosive)$/.exec(field);
  if (match) {
    return stats.resonance[match[1] as 'shield'][match[2] as 'em'] ?? 0;
  }
  if (!(field in values)) {
    throw new Error(`unmapped field ${field}`);
  }
  return values[field]!;
}

const same = (expected: number | boolean | null, value: number | boolean): boolean => {
  if (typeof expected === 'boolean' || typeof value === 'boolean') {
    return expected === value;
  }
  const reference = expected ?? 0;
  return Math.abs(value - reference) <= 1e-4 * Math.max(Math.abs(reference), 1e-3);
};

const BLACK_HOLES = [30845, 30850, 30851, 30852, 30853, 30854];
const isBlackHole = (typeID: number) => BLACK_HOLES.includes(typeID);

/** 给新出现的不一致归类（只在 PYFA_UPDATE 时用），对应 known.json 里的类别 */
function categorize(
  entry: PyfaCase,
  source: PyfaFixture,
  field: string,
  expected: number,
  value: number,
): string {
  const eft = source.efts[entry.id.split('#')[0]!]!;
  const has = (pattern: RegExp) => pattern.test(eft);
  const overheated = entry.states.split(' ').some((code) => code.endsWith('h'));
  // PyFa 把循环时间的浮点误差直接截断（8669.9999 → 8669 毫秒），电容结果差千分之几
  if (field === 'capState' && Math.abs(expected - value) < 5e-3 * Math.abs(expected))
    return 'pyfa-cycle-rounding';
  if (field === 'capStable' || field === 'capState') return 'capacitor-model';
  if (/^(cpu|power)Used$/.test(field) && Math.abs(expected - value) < 0.05) return 'pyfa-rounding';
  // PyFa 导入 EFT 时把货柜里的无人机放进无人机舱（舰船本身没有无人机舱也照放）
  if (field === 'droneDps' && value === 0 && eft.includes('x5\n')) return 'pyfa-cargo-drones';
  if (/^(res\.armor|ehp\.armor|erep\.armor)/.test(field) && has(/Reactive Armor Hardener/))
    return 'pyfa-rah-approx';
  // 黑洞的惯性倍率在 SDE 里是相乘，PyFa 却把它和改装件的百分比排在一条惩罚链里（速度倍率没有这样做）
  if (/^(agility|alignTime)$/.test(field) && entry.environment?.some(isBlackHole))
    return 'pyfa-agility-chain';
  if (field === 'signatureRadius') {
    if (has(/Warp Disruption Field Generator/)) return 'wdfg-signature';
    if (has(/Micro Jump Field Generator/)) return 'mjfg-signature';
    if (has(/Micro Jump Drive/)) return 'mjd-stacking';
  }
  if (/^weapon/.test(field)) {
    if (has(/Siege Module/) && overheated) return 'siege-overheat';
    if (has(/Disruptive Lance/)) return 'lance-ticks';
    if (has(/Defender Launcher|Bomb Launcher/)) return 'reactivation-delay';
    if (has(/Entropic Disintegrator/) && field === 'weaponVolley') return 'spool-volley';
  }
  if (field === 'maxSpeed' && has(/Disruptive Lance|Doomsday/)) return 'doomsday-speed';
  if (field === 'maxSpeed' && has(/Cloak/)) return 'cloak-mwd-speed';
  if (/hull/.test(field) && has(/Emergency Hull Energizer/)) return 'emergency-hull-energizer';
  if (field === 'scanStrength' && has(/Entosis/)) return 'entosis-scan-strength';
  if (field === 'droneDps' && entry.fighters.length > 0) return 'fighter-bomb';
  if (field === 'scanResolution' && has(/Triage Module/)) return 'triage-scan-resolution';
  if (field === 'scanResolution' && has(/Cloak/)) return 'offline-cloak-scan-resolution';
  if (entry.security !== 0 && has(/CONCORD|Marshal|Enforcer|Pacifier|Monitor/))
    return 'security-status';
  if (field === 'weaponDpsReload' && Math.abs(expected - value) / Math.abs(expected) < 0.001)
    return 'pyfa-reload-rounding';
  return 'unclassified';
}

describe('PyFa 对拍', () => {
  const all = [fixture, structures, boosts, environments].flatMap((source) =>
    source.cases.map((entry) => ({ entry, source })),
  );
  it(`${all.length} 个用例和 PyFa 一致（已知差距除外）`, () => {
    const found: Known = {};
    const details: string[] = [];
    for (const { entry, source } of all) {
      const { stats } = computeCase(entry, source);
      source.fields.forEach((field, index) => {
        const expected = entry.expected[index] ?? null;
        const value = actual(stats, field);
        if (!same(expected, value)) {
          // 已登记的沿用原类别，只有新出现的才重新归类
          const category =
            known[entry.id]?.[field] ??
            categorize(entry, source, field, Number(expected ?? 0), Number(value));
          (found[entry.id] ??= {})[field] = category;
          details.push(
            `${entry.id} ${field}: pyfa ${String(expected)} ours ${String(value)} [${category}]`,
          );
          if (process.env.PYFA_SHOW && category.includes(process.env.PYFA_SHOW))
            console.log(details[details.length - 1]);
        }
      });
    }

    if (process.env.PYFA_UPDATE) {
      // 重写 PyFa 用例的登记；graph: 开头的伤害图登记原样保留，已有条目沿用原顺序和原类别
      const written: Known = {};
      for (const [id, fields] of Object.entries(known)) {
        if (id.startsWith('graph:')) {
          written[id] = fields;
          continue;
        }
        const changed = found[id];
        if (!changed) {
          continue;
        }
        const ordered: Record<string, string> = {};
        for (const field of Object.keys(fields)) {
          if (changed[field] !== undefined) {
            ordered[field] = changed[field]!;
          }
        }
        for (const [field, category] of Object.entries(changed)) {
          if (!(field in ordered)) {
            ordered[field] = category;
          }
        }
        written[id] = ordered;
      }
      for (const [id, fields] of Object.entries(found)) {
        if (!written[id]) {
          written[id] = fields;
        }
      }
      writeFileSync(knownPath, `${JSON.stringify(written, null, 1)}\n`);
      return;
    }

    const unexpected = details.filter((line) => {
      const [id, rest] = line.split(' ', 2);
      return !known[id!]?.[rest!.replace(/:$/, '')];
    });
    const fixed = Object.entries(known)
      // 伤害图的登记由 damageGraph.spec.ts 自己检查
      .filter(([id]) => !id.startsWith('graph:'))
      .flatMap(([id, fields]) =>
        Object.keys(fields)
          .filter((field) => !found[id]?.[field])
          .map((field) => `${id} ${field} [${fields[field]}]`),
      );
    expect(unexpected, '新出现的不一致').toEqual([]);
    expect(fixed, '已经一致了，请从 known.json 删除').toEqual([]);
    // 单独跑约 3 秒，全量并行时会慢很多
  }, 120_000);
});

describe('舰载机计入换弹的 DPS', () => {
  // PyFa 的 DPS 比较里不含舰载机换弹，单独记几个它算出的值（全 5 技能）
  const cases: [string, number, number][] = [
    ['[Nidhoggur, t]\n\nEinherji II x6\n', 521.0758928571429, 398.96776018099547],
    [
      '[Thanatos, t]\n\nFighter Support Unit I\n\nTemplar II x6\n',
      580.2525845864661,
      438.74206255879585,
    ],
    ['[Nyx, t]\n\nMantis II x3\n', 1790.9912109375, 1502.9296875],
    ['[Nyx, t]\n\nCyclops II x3\n', 1875.392578125, 1573.7560096153848],
  ];
  const all5 = Object.fromEntries(fixture.skillIDs.map((id) => [id, 5]));

  it.each(cases)('%s', (eft, dps, withReload) => {
    const { fit, launched } = normalizeBays(
      post_load({ ...load_eft(eft), character: { skills: all5 } }),
    );
    const { stats } = computeFit(fit, {
      fighters: Object.entries(launched).map(([typeID, count]) => ({
        typeID: Number(typeID),
        count,
      })),
      validate: false,
    });
    expect(stats.fighterDps).toBeCloseTo(dps, 3);
    expect(stats.withReload.fighter).toBeCloseTo(withReload, 3);
    expect(stats.withReload.total).toBeCloseTo(withReload, 3);
  });
});
