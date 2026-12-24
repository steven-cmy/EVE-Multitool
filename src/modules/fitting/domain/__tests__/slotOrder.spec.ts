// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  load_dna,
  load_eft,
  load_esf,
  load_esf_link,
  load_esi_fitting,
  post_load,
  save_eft,
  save_esf,
  save_esf_link,
  save_esi_fitting,
  type Fit,
} from '@eveshipfit/dogma-engine';
import { initEngineFromBytes, loadEftLenient } from '../engine/esf';
import { computeFit } from '../engine/compute';
import { buildEsiFitting } from '../esiFitting';
import { NO_EXPORT_DETAILS } from '../exportDetails';
import { buildDna, buildFittingXml, parseFittingXml, xmlSlots } from '../formats';
import { normalizeEft } from '../importDetect';
import { toEft } from '../model';

/** 排好的槽位顺序和中间的空槽，经过每种导出再导入都不能变 */

const root = process.cwd();
const dist = join(root, 'node_modules/@eveshipfit/sde/dist');
const getNames = async () => new Uint8Array(readFileSync(join(dist, 'names.dat')));

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(dist, 'sde.dat'))),
  );
});

const NAMES: Record<number, string> = {
  12044: 'Enyo',
  2048: 'Damage Control II',
  10190: 'Magnetic Field Stabilizer II',
  448: 'Warp Scrambler II',
  438: '1MN Afterburner II',
  3178: 'Light Neutron Blaster II',
  12612: 'Void S',
};
const nameOf = (id: number) => NAMES[id] ?? `#${id}`;

const RACKS = new Set(['high', 'medium', 'low', 'rig', 'subsystem', 'service']);
const layout = (fit: Fit) =>
  fit.items
    .flatMap((item) =>
      RACKS.has(item.slot.type) && 'index' in item.slot
        ? [`${item.slot.type}${item.slot.index}=${nameOf(item.type_id)}`]
        : [],
    )
    .sort();

/** 每排都有空槽：开头、中间和末尾 */
const EXPECTED = [
  'high0=Light Neutron Blaster II',
  'high2=Light Neutron Blaster II',
  'low1=Damage Control II',
  'low2=Magnetic Field Stabilizer II',
  'medium0=Warp Scrambler II',
  'medium2=1MN Afterburner II',
];
const fit = (): Fit =>
  ({
    name: 'x',
    ship: { type_id: 12044 },
    items: [
      { type_id: 3178, slot: { type: 'high', index: 2 }, state: 'active', charge: { type_id: 12612 } },
      { type_id: 438, slot: { type: 'medium', index: 2 }, state: 'active' },
      { type_id: 10190, slot: { type: 'low', index: 2 }, state: 'offline' },
      { type_id: 3178, slot: { type: 'high', index: 0 }, state: 'active', charge: { type_id: 12612 } },
      { type_id: 448, slot: { type: 'medium', index: 0 }, state: 'active' },
      { type_id: 2048, slot: { type: 'low', index: 1 }, state: 'active' },
    ],
  }) as unknown as Fit;
const slots = { high: 5, medium: 3, low: 4, rig: 2, subsystem: 0, service: 0 };

describe('导出再导入，槽位顺序和空槽不变', () => {
  it('EFT：末尾和整排的空槽也写出来', () => {
    const text = toEft(fit(), 'x', nameOf, { ...NO_EXPORT_DETAILS, slots });
    expect(text).toBe(
      [
        '[Enyo, x]',
        '',
        '[Empty Low slot]',
        'Damage Control II',
        'Magnetic Field Stabilizer II /OFFLINE',
        '[Empty Low slot]',
        '',
        'Warp Scrambler II',
        '[Empty Med slot]',
        '1MN Afterburner II',
        '',
        'Light Neutron Blaster II, Void S',
        '[Empty High slot]',
        'Light Neutron Blaster II, Void S',
        '[Empty High slot]',
        '[Empty High slot]',
        '',
        '[Empty Rig slot]',
        '[Empty Rig slot]',
        '',
      ].join('\n'),
    );
    expect(layout(load_eft(normalizeEft(text)))).toEqual(EXPECTED);
  });

  it('XML', () => {
    const items = xmlSlots(parseFittingXml(buildFittingXml(fit(), 'x', nameOf))[0]!).items;
    expect(
      items
        .filter((item) => item.kind)
        .map((item) => `${item.kind}${item.index}=${item.typeName}`)
        .sort(),
    ).toEqual(EXPECTED);
  });

  it('写回游戏的请求体、ESI JSON、ESF 文本、分享链接和引擎的 EFT', () => {
    expect(layout(load_esi_fitting(buildEsiFitting(fit(), 'x') as never))).toEqual(EXPECTED);
    expect(layout(load_esi_fitting(save_esi_fitting(fit())))).toEqual(EXPECTED);
    expect(layout(load_esf(save_esf(fit())))).toEqual(EXPECTED);
    expect(layout(load_esf_link(save_esf_link(fit())))).toEqual(EXPECTED);
    expect(layout(load_eft(save_eft(fit())))).toEqual(EXPECTED);
  });

  it('DNA 没有槽位信息：导入后从每排第一个槽位排起', () => {
    expect(layout(load_dna(buildDna(fit())))).toEqual([
      'high0=Light Neutron Blaster II',
      'high1=Light Neutron Blaster II',
      'low0=Damage Control II',
      'low1=Magnetic Field Stabilizer II',
      'medium0=Warp Scrambler II',
      'medium1=1MN Afterburner II',
    ]);
  });
});

describe('导入 EFT 时保留空槽', () => {
  it('其它语言写的空槽按同一段的装备判断是哪一排', async () => {
    const { fit: loaded, skipped } = await loadEftLenient(
      normalizeEft(
        '[Enyo, x]\n\n[空的低槽]\nDamage Control II\nMagnetic Field Stabilizer II\n\nWarp Scrambler II\n[空的中槽]\n1MN Afterburner II\n\nLight Neutron Blaster II, Void S\n[空的高槽]\nLight Neutron Blaster II, Void S\n',
      ),
      getNames,
    );
    expect(skipped).toEqual([]);
    expect(layout(loaded)).toEqual(EXPECTED);
  });

  it('Mid / Medium / Hi 的写法也认，不会整份报错', async () => {
    const { fit: loaded } = await loadEftLenient(
      normalizeEft(
        '[Enyo, x]\n[Empty Mid slot]\n[Empty Medium slot]\n1MN Afterburner II\n\n[Empty Hi slot]\nLight Neutron Blaster II\n',
      ),
      getNames,
    );
    expect(layout(loaded)).toEqual(['high1=Light Neutron Blaster II', 'medium2=1MN Afterburner II']);
  });

  it('认不出的装备留下空槽，后面的装备不往前移', async () => {
    const { fit: loaded, skipped } = await loadEftLenient(
      '[Enyo, x]\nWarp Scrambler II\nNo Such Module\n1MN Afterburner II\n\nNo Such Cargo x5\n',
      getNames,
    );
    expect(skipped).toEqual(['No Such Module', 'No Such Cargo']);
    expect(layout(loaded)).toEqual(['medium0=Warp Scrambler II', 'medium2=1MN Afterburner II']);
  });
});

describe('计算结果里的热量属性', () => {
  const heatOf = (level: number) => {
    const source = fit();
    const items = source.items.map((item) => ({ ...item, state: 'overload' as const }));
    return computeFit(
      post_load({ ...source, items, character: { skills: { 28164: level } } } as Fit),
    ).stats;
  };

  it('舰船的产热系数和每排衰减系数和 EVE University Wiki 的表一致', () => {
    const ship = heatOf(0).heat!;
    expect(ship.generation).toBe(1);
    expect(ship.attenuation.high).toBeCloseTo(0.707, 2);
    expect(ship.attenuation.medium).toBeCloseTo(0.5, 5);
    expect(ship.attenuation.low).toBeCloseTo(0.63, 5);
  });

  it('热力学每级减少 5% 热量伤害，不影响产热率；不能超载的装备是 0', () => {
    const untrained = heatOf(0).modules!['medium-0']!.heat!;
    const trained = heatOf(5).modules!['medium-0']!.heat!;
    expect(untrained.hp).toBe(40);
    expect(untrained.cycle).toBe(5);
    expect(trained.damage / untrained.damage).toBeCloseTo(0.75, 5);
    expect(trained.absorption).toBe(untrained.absorption);
    expect(heatOf(0).modules!['low-2']!.heat!.damage).toBe(0);
  });
});
