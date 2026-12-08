import { describe, expect, it } from 'vitest';
import { estimateBpcCopyCost } from '../estimate';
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
    ).toEqual({ bpc: true, bpcRuns: 9 });
    expect(parseContractDetails('BLUEPRINT COPY')).toEqual({ bpc: true, bpcRuns: 1 });
    expect(parseContractDetails('蓝图拷贝 - 运行: 3 - 材料: 2 - 生产力: 4')).toEqual({ bpc: true, bpcRuns: 3 });
  });

  it('没有语言标记时，三个 `标签: 数字` 也认作 BPC', () => {
    expect(parseContractDetails('Kopie - Läufe: 5 - ME: 2 - TE: 4')).toEqual({ bpc: true, bpcRuns: 5 });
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

describe('BPC 拷贝成本', () => {
  const blueprint: SdeBlueprint = {
    blueprintTypeID: 1,
    activities: {
      copying: { time: 100 },
      manufacturing: { materials: [{ typeID: 34, quantity: 1000 }, { typeID: 35, quantity: 100 }], products: [{ typeID: 9, quantity: 1 }] },
    },
  };
  const adjusted = (id: number) => (id === 34 ? 5 : 10);

  it('EIV × 0.02 × 流程数 × (成本指数 + 设施税 + SCC + Alpha 税)', () => {
    // EIV = 1000×5 + 100×10 = 6000；每流程基数 = 6000×0.02 = 120
    // 费率 = 0.05 + 0.0025 + 0.04 = 0.0925（alpha 关闭，不计 alpha 税）
    const one = estimateBpcCopyCost(blueprint, 1, adjusted)!;
    expect(one).toBeCloseTo(120 * 0.0925, 6);
    expect(estimateBpcCopyCost(blueprint, 10, adjusted)).toBeCloseTo(one * 10, 6);
  });

  it('不能拷贝、没有价格或没有蓝图时估不出来', () => {
    expect(estimateBpcCopyCost(undefined, 1, adjusted)).toBeUndefined();
    expect(estimateBpcCopyCost({ ...blueprint, activities: { manufacturing: blueprint.activities.manufacturing } }, 1, adjusted)).toBeUndefined();
    expect(estimateBpcCopyCost(blueprint, 1, () => 0)).toBeUndefined();
  });
});
