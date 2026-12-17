import { describe, expect, it } from 'vitest';
import { parseLines } from '../parse';
import { resolveLines } from '../resolve';

const parsed = (text: string) =>
  parseLines(text).lines.map(({ name, quantity, charge }) =>
    charge ? [name, quantity, charge] : [name, quantity],
  );

/** 假的名称表：只认这些名字，id 就是下标 */
const KNOWN = ['Rifter', '200mm AutoCannon II', 'EMP S', 'Cap Booster 800', 'Tritanium'];
const find = async (name: string) => {
  const index = KNOWN.findIndex((known) => known.toLowerCase() === name.toLowerCase());
  return index < 0 ? undefined : index;
};
/** 装备容量与弹药体积；不给就等于没有数据 */
const VOLUMES: Record<string, { capacity?: number; volume?: number }> = {
  '200mm AutoCannon II': { capacity: 6 },
  'EMP S': { volume: 0.7 },
  Rifter: { capacity: 0 },
};
const volumes = async (typeID: number) => VOLUMES[KNOWN[typeID]!];
const resolved = async (text: string, withVolumes = false) => {
  const { items, unrecognized } = await resolveLines(
    parseLines(text).lines,
    find,
    withVolumes ? volumes : undefined,
  );
  return { items: items.map((item) => [KNOWN[item.typeID], item.quantity]), unrecognized };
};

describe('EFT 配装', () => {
  it('舰船、弹药、空槽、离线、无人机数量与突变块', () => {
    const text = [
      '[Rifter, PvP, v2]',
      '',
      'Damage Control II /OFFLINE',
      '[Empty Low slot]',
      '200mm AutoCannon II, EMP S',
      '1MN Afterburner II [1]',
      '[Empty Rig slot]',
      '',
      'Warrior II x5',
      '',
      '[1] 1MN Afterburner II',
      '  Unstable 1MN Afterburner Mutaplasmid',
      '  speedFactor 130.5, power 12',
    ].join('\r\n');

    expect(parsed(text)).toEqual([
      ['Rifter', 1],
      ['Damage Control II', 1],
      ['200mm AutoCannon II', 1, 'EMP S'],
      ['1MN Afterburner II', 1],
      ['Warrior II', 5],
    ]);
  });
});

describe('游戏内复制', () => {
  it('物品栏与合同物品（制表符，多余列忽略）', () => {
    expect(
      parsed(
        'Tritanium\t12,345\tMineral\t\t123.45 m3\nRifter\t\tFrigate\nDamage Control II\t2\tModule\tFitted',
      ),
    ).toEqual([
      ['Tritanium', 12345],
      ['Rifter', 1],
      ['Damage Control II', 2],
    ]);
  });

  it('没有数量列、数量在前、定向扫描', () => {
    expect(parsed('Rifter\tFrigate')).toEqual([['Rifter', 1]]);
    expect(parsed('250\tTritanium')).toEqual([['Tritanium', 250]]);
    expect(parsed('587\tMy boat\tRifter\t1,234 km')).toEqual([['Rifter', 1]]);
  });

  it('x 数量、× 数量、数量在前、不换行空格作千分位', () => {
    expect(parsed('Tritanium x1,000\nTritanium ×2\n1,000 Tritanium\n1\u00a0000 Tritanium')).toEqual(
      [
        ['Tritanium', 1000],
        ['Tritanium', 2],
        ['Tritanium', 1000],
        ['Tritanium', 1000],
      ],
    );
  });

  it('名称里以 x 开头或结尾的单词不会被当成乘号', () => {
    expect(parsed('5 Xenon\nHelix 5')).toEqual([
      ['Xenon', 5],
      ['Helix', 5],
    ]);
  });
});

describe('resolveLines', () => {
  it('名称以数字结尾时整行优先', async () => {
    expect(
      (await resolved('Cap Booster 800\nCap Booster 800 100\n3 Cap Booster 800')).items,
    ).toEqual([
      ['Cap Booster 800', 1],
      ['Cap Booster 800', 100],
      ['Cap Booster 800', 3],
    ]);
  });

  it('装备与弹药分别匹配，认不出的列出', async () => {
    expect(await resolved('200mm AutoCannon II, EMP S\nRifter, Nothing\nUnknown 5')).toEqual({
      items: [
        ['200mm AutoCannon II', 1],
        ['EMP S', 1],
        ['Rifter', 1],
      ],
      unrecognized: ['Nothing', 'Unknown 5'],
    });
  });

  it('EFT 装备行逗号后没有空格，弹药数量按行累加', async () => {
    const text = '200mm AutoCannon II,EMP S\n200mm AutoCannon II,EMP S\nRifter,EMP S x3';
    expect(await resolved(text)).toEqual({
      items: [
        ['200mm AutoCannon II', 1],
        ['EMP S', 1],
        ['200mm AutoCannon II', 1],
        ['EMP S', 1],
        ['Rifter', 3],
        ['EMP S', 3],
      ],
      unrecognized: [],
    });
  });

  it('没写数量的装备,弹药行按装满算，写了数量以数量为准，缺数据按 1 发', async () => {
    const text = [
      '200mm AutoCannon II,EMP S',
      '2 x 200mm AutoCannon II,EMP S',
      '200mm AutoCannon II,EMP S x3',
      'Rifter,EMP S',
    ].join('\n');
    expect((await resolved(text, true)).items).toEqual([
      ['200mm AutoCannon II', 1],
      ['EMP S', 8],
      ['200mm AutoCannon II', 2],
      ['EMP S', 2],
      ['200mm AutoCannon II', 3],
      ['EMP S', 3],
      ['Rifter', 1],
      ['EMP S', 1],
    ]);
  });

  it('数量无效的行不计入', async () => {
    expect(await resolved('Tritanium 0')).toEqual({ items: [], unrecognized: ['Tritanium 0'] });
  });
});
