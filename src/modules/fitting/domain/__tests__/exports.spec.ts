// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { load_eft, type Fit, type FitItem } from '@eveshipfit/dogma-engine';
import { initEngineFromBytes } from '../engine/esf';
import {
  NO_EXPORT_DETAILS,
  findMutaplasmid,
  mutationDetails,
  type ExportDetails,
} from '../exportDetails';
import { buildDna, buildFittingXml } from '../formats';
import { toEft } from '../model';

const root = join(__dirname, '../../../../..');

beforeAll(async () => {
  await initEngineFromBytes(
    new Uint8Array(
      readFileSync(join(root, 'node_modules/@eveshipfit/dogma-engine/esf_dogma_engine_bg.wasm')),
    ),
    new Uint8Array(readFileSync(join(root, 'node_modules/@eveshipfit/sde-pyfa/dist/sde.dat'))),
  );
});

const NAMES: Record<number, string> = {
  587: 'Rifter',
  519: 'Gyrostabilizer II',
  49730: 'Abyssal Gyrostabilizer',
  49733: 'Unstable Gyrostabilizer Mutaplasmid',
  2048: 'Damage Control II',
  3074: '150mm Railgun II',
  222: 'Antimatter Charge S',
  2466: 'Hornet II',
  28668: 'Nanite Repair Paste',
  29984: 'Tengu',
  45626: 'Tengu Core - Augmented Graviton Reactor',
  23913: 'Nyx',
  40556: 'Templar II',
};
const nameOf = (id: number) => NAMES[id] ?? `#${id}`;
const ATTRIBUTE_NAMES: Record<number, string> = {
  50: 'cpu',
  64: 'damageMultiplier',
  204: 'speedMultiplier',
};

/** 陀螺稳定器的突变质体（数据来自 SDE 的 dynamicItemAttributes） */
const GYRO_MUTAPLASMIDS = [
  { id: 49731, bases: [519], ranges: { 50: [0.95, 1.25], 64: [0.995, 1.008], 204: [0.985, 1.01] } },
  { id: 49732, bases: [519], ranges: { 50: [0.85, 1.3], 64: [0.989, 1.014], 204: [0.98, 1.015] } },
  { id: 49733, bases: [519], ranges: { 50: [0.8, 1.5], 64: [0.98, 1.02], 204: [0.975, 1.025] } },
] as { id: number; bases: number[]; ranges: Record<string, [number, number]> }[];
const GYRO_BASE: Record<number, number> = { 50: 30, 64: 1.1, 204: 0.895 };

const mutatedGyro: FitItem = {
  type_id: 49730,
  slot: { type: 'low', index: 0 },
  state: 'online',
  mutation: { base: 519, attributes: { 50: 36, 64: 1.12, 204: 0.88 } },
} as FitItem;

const gyroDetails = (): ExportDetails => ({
  ...NO_EXPORT_DETAILS,
  mutation: (item) =>
    item === mutatedGyro
      ? mutationDetails(
          item,
          findMutaplasmid(item, GYRO_MUTAPLASMIDS, (attribute) => GYRO_BASE[attribute]),
          (attribute) => ATTRIBUTE_NAMES[attribute],
        )
      : undefined,
});

describe('突变装备导出', () => {
  it('选出所有属性倍率都在范围内的突变质体', () => {
    // 伤害倍率 1.12 / 1.1 ≈ 1.018，只有 Unstable 的范围（≤ 1.02）放得下
    expect(findMutaplasmid(mutatedGyro, GYRO_MUTAPLASMIDS, (id) => GYRO_BASE[id])?.id).toBe(49733);
    // 不是这件原版装备的质体不选
    expect(
      findMutaplasmid(mutatedGyro, [{ ...GYRO_MUTAPLASMIDS[0]!, bases: [520] }], () => 1),
    ).toBe(undefined);
  });

  it('EFT 按 PyFa 的写法带突变块，引擎读回来数值不变', () => {
    const fit = {
      ship: { type_id: 587 },
      items: [mutatedGyro, { type_id: 2048, slot: { type: 'low', index: 1 }, state: 'active' }],
    } as unknown as Fit;
    const text = toEft(fit, 'Test', nameOf, gyroDetails());
    expect(text).toBe(
      [
        '[Rifter, Test]',
        '',
        'Gyrostabilizer II [1]',
        'Damage Control II',
        '',
        '[1] Gyrostabilizer II',
        '  Unstable Gyrostabilizer Mutaplasmid',
        '  cpu 36, damageMultiplier 1.12, speedMultiplier 0.88',
        '',
      ].join('\n'),
    );

    const loaded = load_eft(text);
    const gyro = loaded.items.find((item) => item.slot.type === 'low' && item.slot.index === 0)!;
    expect(gyro.type_id).toBe(49730);
    expect(gyro.mutation?.base).toBe(519);
    const attributes = gyro.mutation!.attributes!;
    const values = attributes instanceof Map ? Object.fromEntries(attributes) : attributes;
    expect(values).toEqual({ 50: 36, 64: 1.12, 204: 0.88 });
  });

  it('查不到突变信息时写深渊装备本身的名字', () => {
    const fit = { ship: { type_id: 587 }, items: [mutatedGyro] } as unknown as Fit;
    expect(toEft(fit, 'Test', nameOf)).toBe('[Rifter, Test]\n\nAbyssal Gyrostabilizer\n');
  });

  it('XML 的突变装备带 base_type / mutaplasmid / mutated_attrs', () => {
    const fit = { ship: { type_id: 587 }, items: [mutatedGyro] } as unknown as Fit;
    expect(buildFittingXml(fit, 'Test', nameOf, gyroDetails())).toContain(
      '<hardware slot="low slot 0" type="Abyssal Gyrostabilizer" base_type="Gyrostabilizer II" mutaplasmid="Unstable Gyrostabilizer Mutaplasmid" mutated_attrs="cpu 36, damageMultiplier 1.12, speedMultiplier 0.88"/>',
    );
  });
});

describe('DNA / XML 导出', () => {
  const details: ExportDetails = {
    ...NO_EXPORT_DETAILS,
    chargesLoaded: (item) => (item.type_id === 3074 ? 40 : 1),
    isCharge: (typeID) => typeID === 222,
  };
  const railgun = (index: number): FitItem =>
    ({
      type_id: 3074,
      slot: { type: 'high', index },
      state: 'active',
      charge: { type_id: 222 },
    }) as FitItem;

  it('DNA：子系统在前，同类装备合并，弹药按装填数量计入，货柜只写弹药，不带 fitting: 前缀', () => {
    const fit = {
      ship: { type_id: 29984 },
      items: [
        railgun(0),
        railgun(1),
        { type_id: 2048, slot: { type: 'low', index: 0 }, state: 'active' },
        { type_id: 45626, slot: { type: 'subsystem', index: 0 }, state: 'online' },
        { type_id: 2466, slot: { type: 'drone_bay' }, state: 'offline', quantity: 5 },
        { type_id: 222, slot: { type: 'cargo' }, state: 'offline', quantity: 1000 },
        { type_id: 28668, slot: { type: 'cargo' }, state: 'offline', quantity: 50 },
      ],
    } as unknown as Fit;
    expect(buildDna(fit, details)).toBe('29984:45626;1:3074;2:2048;1:2466;5:222;1080::');
  });

  it('DNA 带上舰载机', () => {
    const fit = {
      ship: { type_id: 23913 },
      items: [{ type_id: 40556, slot: { type: 'fighter_bay' }, state: 'offline', quantity: 9 }],
    } as unknown as Fit;
    expect(buildDna(fit, details)).toBe('23913:40556;9::');
  });

  it('XML：装填的弹药不占槽位，按数量合并进货柜', () => {
    const fit = {
      ship: { type_id: 587 },
      items: [
        railgun(0),
        railgun(1),
        { type_id: 222, slot: { type: 'cargo' }, state: 'offline', quantity: 100 },
      ],
    } as unknown as Fit;
    const xml = buildFittingXml(fit, 'Test', nameOf, details);
    expect(xml.match(/<hardware[^>]*>/g)).toEqual([
      '<hardware slot="hi slot 0" type="150mm Railgun II"/>',
      '<hardware slot="hi slot 1" type="150mm Railgun II"/>',
      '<hardware slot="cargo" type="Antimatter Charge S" qty="180"/>',
    ]);
  });
});
