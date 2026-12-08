import { describe, expect, it } from 'vitest';
import { estimateBpc, inventionSourcesOf, isSpecialMetaGroup, mayHaveOriginal, T2_ORIGINAL_ERA_MAX_TYPE_ID } from '../estimate';
import { parseKillmail, parseContractDetails, parseLootLine, parseQuantity } from '../formats';
import { parseLines } from '../parse';
import { resolveLines } from '../resolve';
import type { SdeBlueprint } from '@/api/sde/types';

describe('击杀报告', () => {
  const killmail = [
    '2013.06.15 17:28:00',
    '',
    'Victim: Some poor victim',
    'Corp: Victim\'s Corp',
    'Destroyed: Scimitar',
    'Security: 0.9',
    '',
    'Involved parties:',
    '',
    'Name: Ganker (laid the final blow)',
    'Ship: Rifter',
    '',
    'Destroyed items:',
    '',
    'Medium Armor Maintenance Bot I, Qty: 3 (Drone Bay)',
    'Tengu Engineering - Capacitor Regeneration Matrix',
    'Power Diagnostic System II (Cargo)',
    '',
    'Dropped items:',
    '',
    'Warrior II (Drone Bay)',
  ].join('\n');

  it('只取物品行，并标出掉落 / 摧毁段', () => {
    expect(parseKillmail(killmail)?.map(({ name, quantity, section }) => [name, quantity, section])).toEqual([
      ['Medium Armor Maintenance Bot I', 3, 'destroyed'],
      ['Tengu Engineering - Capacitor Regeneration Matrix', 1, 'destroyed'],
      ['Power Diagnostic System II', 1, 'destroyed'],
      ['Warrior II', 1, 'dropped'],
    ]);
  });

  it('数量标签不论什么语言；中文段标题认得出，不认识的语言归入未知段', () => {
    const text = '2013.06.15 17:28:00\n\n被摧毁的物品:\n\n中型装甲维修机器人 I, 数量: 3 (无人机挂舱)\n\n掉落物品:\n\n勇士 II\n\nZerstörte Gegenstände:\n\nRifter';
    expect(parseKillmail(text)?.map(({ name, quantity, section }) => [name, quantity, section])).toEqual([
      ['中型装甲维修机器人 I', 3, 'destroyed'],
      ['勇士 II', 1, 'dropped'],
      ['Rifter', 1, 'unknown'],
    ]);
  });

  it('不是日期开头就不是击杀报告', () => {
    expect(parseKillmail('Tritanium 100')).toBeUndefined();
  });

  it('parseLines 直接走击杀报告', () => {
    expect(parseLines(killmail).lines).toHaveLength(4);
  });
});

describe('战利品记录', () => {
  it('has looted 行，千位分隔符含撇号', () => {
    expect(parseLootLine('03:21:19 Some dude has looted 5 x Garde II')).toMatchObject({ name: 'Garde II', quantity: 5 });
    expect(parseLootLine("03:21:19 A cool dude has looted 5'000 x Garde II")).toMatchObject({ name: 'Garde II', quantity: 5000 });
  });

  it('不依赖英文单词：任何 `时间 玩家 … 数量 x 名称` 都行', () => {
    expect(parseLootLine('03:21:19 某玩家 拾取了 12 x 加德 II')).toMatchObject({ name: '加德 II', quantity: 12 });
  });

  it('制表符版和表头', () => {
    const text = 'Time\tCharacter\tItem Type\tQuantity\tItem Group\n2019.01.01 10:00\tBob\tTritanium\t1,000\tMineral';
    expect(parseLines(text).lines.map(({ name, quantity }) => [name, quantity])).toEqual([['Tritanium', 1000]]);
  });

  it('普通行不受影响', () => {
    expect(parseLootLine('Tritanium x 5')).toBeUndefined();
  });
});

describe('合同物品与 BPC', () => {
  it('详情列：流程数取第一个数字，只有标记时按 1', () => {
    expect(
      parseContractDetails('BLUEPRINT COPY - Runs: 9 - Material Level: 29 - Productivity Level: 0'),
    ).toEqual({ bpc: true, bpcRuns: 9, bpcMe: 29 });
    expect(parseContractDetails('BLUEPRINT COPY')).toEqual({ bpc: true, bpcRuns: 1 });
    expect(parseContractDetails('蓝图拷贝 - 运行: 3 - 材料: 2 - 生产力: 4')).toEqual({ bpc: true, bpcRuns: 3, bpcMe: 2 });
  });

  it('没有语言标记时，三个 `标签: 数字` 也认作 BPC', () => {
    expect(parseContractDetails('Kopie - Läufe: 5 - ME: 2 - TE: 4')).toEqual({ bpc: true, bpcRuns: 5, bpcMe: 2 });
  });

  it('其它详情不是 BPC', () => {
    expect(parseContractDetails('Fitted 72% damaged')).toEqual({ bpc: false });
    expect(parseContractDetails('')).toEqual({ bpc: false });
    expect(parseContractDetails('Material Level: 10 - Productivity Level: 20')).toEqual({ bpc: false });
  });

  it('合同行带出 BPC 标记，其余合同行照旧', () => {
    const text = [
      'Armageddon Blueprint\t1\tBattleship Blueprint\tBlueprint\tBLUEPRINT COPY - Runs: 9 - Material Level: 29 - Productivity Level: 0',
      'Rokh\t1\tBattleship\tShip\t',
      'Scorch M\t2\tAdvanced Pulse Laser Crystal\tCharge\tFitted 72% damaged',
    ].join('\n');
    expect(parseLines(text).lines.map(({ name, quantity, bpc, bpcRuns }) => [name, quantity, bpc, bpcRuns])).toEqual([
      ['Armageddon Blueprint', 1, true, 9],
      ['Rokh', 1, undefined, undefined],
      ['Scorch M', 2, undefined, undefined],
    ]);
  });

  it('resolveLines 把 BPC 与击杀段带到结果里', async () => {
    const find = async (name: string) => (name === 'Armageddon Blueprint' ? 1 : name === 'Rifter' ? 2 : undefined);
    const { items } = await resolveLines(
      [
        { raw: 'a', name: 'Armageddon Blueprint', quantity: 1, bpc: true, bpcRuns: 9 },
        { raw: 'b', name: 'Rifter', quantity: 2, section: 'dropped' },
      ],
      find,
    );
    expect(items).toEqual([
      { typeID: 1, quantity: 1, bpc: true, bpcRuns: 9 },
      { typeID: 2, quantity: 2, section: 'dropped' },
    ]);
  });
});

describe('parseQuantity', () => {
  it('撇号也是千位分隔符', () => {
    expect(parseQuantity("5'000")).toBe(5000);
  });
});

describe('BPC 估价区间', () => {
  const material = (typeID: number, quantity: number) => ({ typeID, quantity });
  const manufacturing = (product: number, quantity = 50) => ({
    materials: [material(34, quantity)],
    products: [{ typeID: product, quantity: 1 }],
  });
  // T1 蓝图 100：能拷贝，能发明出 T2 蓝图 900 和 910
  const t1: SdeBlueprint = {
    blueprintTypeID: 100,
    activities: {
      copying: { time: 100 },
      manufacturing: { materials: [material(34, 1000)], products: [{ typeID: 9, quantity: 1 }] },
      invention: {
        materials: [material(35, 2)],
        products: [
          { typeID: 900, quantity: 10, probability: 0.34 },
          { typeID: 910, quantity: 10, probability: 0.34 },
          { typeID: 920, quantity: 10, probability: 0.34 },
        ],
      },
    },
  };
  // 900：不可能有原图的 T2（没有拷贝活动，只能发明）；910：带拷贝活动的 T2（可能来自原图拷贝，下限按拷贝）
  const t2NoOriginal: SdeBlueprint = { blueprintTypeID: 900, activities: { manufacturing: manufacturing(10) } };
  const t2Original: SdeBlueprint = {
    blueprintTypeID: 910,
    activities: { copying: { time: 100 }, manufacturing: manufacturing(10) },
  };
  // 920：Revelations II 之后的 T2（成品 typeID 在 T2_ORIGINAL_ERA_MAX_TYPE_ID 之后），即使有拷贝活动也不可能有原图
  const t2Late: SdeBlueprint = {
    blueprintTypeID: 920,
    activities: { copying: { time: 100 }, manufacturing: manufacturing(T2_ORIGINAL_ERA_MAX_TYPE_ID + 1) },
  };
  // 700：势力蓝图，SDE 里带拷贝活动，但流通中没有原图；800：什么路径都没有
  const faction: SdeBlueprint = {
    blueprintTypeID: 700,
    activities: { copying: { time: 100 }, manufacturing: manufacturing(11) },
  };
  const nothing: SdeBlueprint = { blueprintTypeID: 800, activities: { manufacturing: manufacturing(11) } };
  // T3：遗物 5000 逆向出两种 T3 蓝图（只有 invention 活动）；950 是其中一种
  const relic: SdeBlueprint = {
    blueprintTypeID: 5000,
    activities: {
      invention: {
        materials: [material(35, 3)],
        products: [
          { typeID: 950, quantity: 20, probability: 0.26 },
          { typeID: 951, quantity: 20, probability: 0.26 },
        ],
      },
    },
  };
  const t3: SdeBlueprint = { blueprintTypeID: 950, activities: { copying: { time: 100 }, manufacturing: manufacturing(12) } };
  const table = [t1, t2NoOriginal, t2Original, t2Late, faction, nothing, relic, t3];
  const adjusted = (id: number) => (id === 34 ? 5 : 10);
  const prices = (map: Record<number, number>) => (id: number) => map[id] ?? 0;
  const base = prices({ 34: 6, 35: 10, 10: 1000, 11: 1000, 5000: 200 });
  const estimate = (
    blueprint: SdeBlueprint,
    runs: number,
    options: { me?: number; price?: (id: number) => number; special?: boolean } = {},
  ) =>
    estimateBpc({
      blueprint,
      sources: inventionSourcesOf(blueprint.blueprintTypeID, table),
      runs,
      me: options.me ?? 0,
      special: options.special ?? false,
      adjustedPrice: adjusted,
      referencePrice: options.price ?? base,
    });

  // 5 流程、ME0：材料 5×50×6 = 1500；EIV = 50×5×5 = 1250，任务费 = 1250×0.0925 = 115.625
  // 成本 1615.625；成品 5×1000，扣 7.5% 税 = 4625；剩余价值 = 4625 − 1615.625×1.1
  const residual = 4625 - 1615.625 * 1.1;
  const inventionLow = ((9.25 + 2 * 10 + 9.25) / (0.34 * (1 + 5 / 40 + 10 / 30)) / 10) * 5;

  it('T1：下限 = 拷贝任务费 EIV × 0.02 × 流程数 × (成本指数 + 设施税 + SCC)', () => {
    // EIV = 1000×5 = 5000；每流程 100；费率 0.05 + 0.0025 + 0.04 = 0.0925。成品 9 没价格，上限等于下限
    const one = estimate(t1, 1);
    expect(one).toMatchObject({ basis: 'copy', lossMaking: false });
    expect(one.low).toBeCloseTo(100 * 0.0925, 6);
    expect(one.high).toBe(one.low);
    expect(estimate(t1, 10).low).toBeCloseTo(100 * 0.0925 * 10, 6);
  });

  it('T2：下限 = 每次尝试（发明任务费 + 数据核心 + 输入 T1 拷贝）÷ 成功率，按流程摊开', () => {
    const result = estimate(t2NoOriginal, 5);
    expect(result.basis).toBe('invention');
    expect(result.low).toBeCloseTo(inventionLow, 6);
    expect(result.high).toBeCloseTo(residual, 6);
    expect(result.lossMaking).toBe(false);
  });

  it('Revelations II 之前、带拷贝活动的 T2：可能来自原图，下限取拷贝成本（比发明便宜），不依赖合同里的 ME / TE', () => {
    // EIV = 50×5 = 250，每流程 250 × 0.02 = 5，费率 0.0925
    const result = estimate(t2Original, 5);
    expect(result.basis).toBe('copy');
    expect(result.low).toBeCloseTo(5 * 0.0925 * 5, 6);
    expect(result.low).toBeLessThan(inventionLow);
    expect(estimate(t2Original, 5, { me: 7 }).low).toBeCloseTo(result.low, 6);
  });

  it('Revelations II 的时间界线：Trinity 才出的类别按组别排除，其余按 typeID 近似', () => {
    expect(mayHaveOriginal(11371, 324)).toBe(true); // Wolf（突击护卫舰）
    expect(mayHaveOriginal(11387, 893)).toBe(false); // Hyena（电子攻击舰，Trinity），typeID 虽小也排除
    expect(mayHaveOriginal(22428, 898)).toBe(false); // Redeemer（黑隐特勤舰）
    expect(mayHaveOriginal(28659, 900)).toBe(false);
    expect(mayHaveOriginal(T2_ORIGINAL_ERA_MAX_TYPE_ID, undefined)).toBe(false);
    expect(mayHaveOriginal(undefined, undefined)).toBe(false);
  });

  it('Revelations II 之后的 T2：不可能有原图，即使有拷贝活动也按发明成本', () => {
    const result = estimate(t2Late, 5);
    expect(result.basis).toBe('invention');
    expect(result.low).toBeCloseTo(inventionLow, 6);
  });

  it('带拷贝活动的 T2 算不出拷贝费（缺 adjusted 价）时退回发明成本', () => {
    const result = estimateBpc({
      blueprint: t2Original,
      sources: inventionSourcesOf(910, table),
      runs: 5,
      me: 0,
      special: false,
      adjustedPrice: (id) => (id === 34 ? 0 : 10),
      referencePrice: base,
    });
    expect(result.basis).toBe('invention');
  });

  it('已下架的蓝图或成品：直接不算，上下限都是 0', () => {
    const result = estimateBpc({
      blueprint: t2Original,
      sources: inventionSourcesOf(910, table),
      runs: 5,
      me: 0,
      special: false,
      removed: true,
      adjustedPrice: adjusted,
      referencePrice: base,
    });
    expect(result).toEqual({ basis: 'removed', low: 0, high: 0, lossMaking: false });
  });

  it('T3：下限 = 逆向工程期望成本（遗物 + 数据核心 + 任务费）÷ 成功率 × 产物种类数，按流程摊开', () => {
    // 任务费 = 遗物 adjusted 10 × 0.02 × 0.0925；数据核心 3×10；遗物 200；成功率 0.26 × (1 + 5/40 + 10/30)
    const attempt = 10 * 0.02 * 0.0925 + 3 * 10 + 200;
    const perRun = ((attempt / (0.26 * (1 + 5 / 40 + 10 / 30))) * 2) / 20;
    const result = estimate(t3, 5);
    expect(result.basis).toBe('reverse');
    expect(result.low).toBeCloseTo(perRun * 5, 6);
  });

  it('T3 没有遗物价格：下限为 0，仍标为逆向工程', () => {
    expect(estimate(t3, 5, { price: prices({ 34: 6, 35: 10 }) })).toMatchObject({ basis: 'reverse', low: 0 });
  });

  it('势力等特殊蓝图：即使 SDE 里有拷贝活动，下限也是 0，上限按剩余价值', () => {
    const result = estimate(faction, 5, { special: true });
    expect(result.basis).toBe('special');
    expect(result.low).toBe(0);
    expect(result.high).toBeCloseTo(residual, 6);
  });

  it('什么路径都没有：下限 0', () => {
    expect(estimate(nothing, 5)).toMatchObject({ basis: 'none', low: 0 });
  });

  it('特殊蓝图的元组别', () => {
    expect([1, 2, 14, undefined].map(isSpecialMetaGroup)).toEqual([false, false, false, false]);
    expect([3, 4, 5, 6, 15, 19, 54].every(isSpecialMetaGroup)).toBe(true);
  });

  it('合同里的 ME 会减少材料，上限升高', () => {
    // ME10：材料 5×50×0.9 = 225 个
    expect(estimate(t2NoOriginal, 5, { me: 10 }).high).toBeGreaterThan(estimate(t2NoOriginal, 5).high);
  });

  it('造一遍亏钱：上限压到下限，并标出', () => {
    const result = estimate(t2NoOriginal, 5, { price: prices({ 34: 6, 35: 10, 10: 100 }) });
    expect(result.lossMaking).toBe(true);
    expect(result.high).toBe(result.low);
  });

  it('T2 缺数据核心价格：下限为 0，仍标为发明路径；有成品价时上限照算', () => {
    const result = estimate(t2NoOriginal, 5, { price: prices({ 34: 6, 10: 1000 }) });
    expect(result.basis).toBe('invention');
    expect(result.low).toBe(0);
    expect(result.high).toBeCloseTo(residual, 6);
  });

  it('成品或材料没有价格：上限 = 下限', () => {
    expect(estimate(nothing, 5, { price: prices({ 34: 6 }) })).toMatchObject({ low: 0, high: 0 });
    expect(estimate(nothing, 5, { price: prices({ 11: 1000 }) })).toMatchObject({ low: 0, high: 0 });
  });
});
