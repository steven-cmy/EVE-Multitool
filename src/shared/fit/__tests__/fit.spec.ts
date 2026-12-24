import { describe, expect, it } from 'vitest';
import { parseEft } from '@/modules/fitting/domain/eft';
import { decodeEft, encodeEft, normalizeFit, toEft } from '../fit';

const item = (flag: number, typeID: number, quantity = 1) => ({ flag, typeID, quantity });
const CHARGES = new Set([201, 202]);
const names: Record<number, string> = {
  1: 'Rifter',
  10: 'Gun',
  11: 'Damage Control',
  12: 'Web',
  13: 'Rig',
  201: 'Ammo',
  202: 'Other Ammo',
  300: 'Warrior II',
};
const fit = () =>
  normalizeFit(
    1,
    [
      item(29, 10),
      item(29, 201, 100),
      item(27, 201, 80),
      item(27, 10),
      item(28, 10),
      item(28, 202, 50),
      item(11, 11),
      item(19, 12),
      item(92, 13),
      item(87, 300, 3),
      item(87, 300, 2),
      item(5, 999, 7),
    ],
    (id) => CHARGES.has(id),
  );

describe('normalizeFit', () => {
  it('按槽位归类，弹药挂到同一 flag 的装备上，同样的合并', () => {
    const { slots } = fit();
    expect(slots.high).toEqual([
      { typeID: 10, count: 2, chargeTypeID: 201, chargeQuantity: 180 },
      { typeID: 10, count: 1, chargeTypeID: 202, chargeQuantity: 50 },
    ]);
    expect(slots.low).toEqual([{ typeID: 11, count: 1 }]);
    expect(slots.mid).toEqual([{ typeID: 12, count: 1 }]);
    expect(slots.rig).toEqual([{ typeID: 13, count: 1 }]);
    expect(slots.drone).toEqual([{ typeID: 300, count: 5 }]);
    expect(slots.fighter).toEqual([]);
  });
});

describe('建筑损失', () => {
  it('164–171 是服务槽，写在改装件和子系统之后', () => {
    const structure = normalizeFit(1, [item(164, 10), item(165, 10), item(92, 13)], (id) =>
      CHARGES.has(id),
    );
    expect(structure.slots.service).toMatchObject([{ typeID: 10, count: 2 }]);
    const text = toEft(structure, 'x', (id) => names[id]!);
    expect(text.indexOf('Rig')).toBeLessThan(text.indexOf('Gun'));
  });
});

describe('建筑的量子芯', () => {
  it('180 是核心室，导出时按货柜物品写数量', () => {
    const structure = normalizeFit(1, [item(180, 13), item(164, 10)], (id) => CHARGES.has(id));
    expect(structure.slots.core).toEqual([{ typeID: 13, count: 1 }]);
    expect(toEft(structure, 'x', (id) => names[id]!).trimEnd().endsWith('Rig x1')).toBe(true);
  });
});

describe('toEft', () => {
  it('导出的文本能被 EFT 解析器原样读回', () => {
    const text = toEft(fit(), 'Lost [1]', (id) => names[id]!);
    const parsed = parseEft(text);
    expect(parsed.shipName).toBe('Rifter');
    expect(parsed.fitName).toBe('Lost  1');
    expect(parsed.blocks.map((block) => block.map((line) => line.name))).toEqual([
      ['Damage Control'],
      ['Web'],
      ['Gun', 'Gun', 'Gun'],
      ['Rig'],
      ['Warrior II x5'],
    ]);
    expect(parsed.blocks[2]!.map((line) => line.charge)).toEqual(['Ammo', 'Other Ammo', 'Ammo']);
  });

  it('保持击杀邮件里的槽位顺序，中间的空槽写成空槽', () => {
    const text = toEft(
      normalizeFit(
        1,
        [item(33, 10), item(27, 10), item(27, 201, 80), item(30, 12), item(20, 12), item(93, 13)],
        (id) => CHARGES.has(id),
      ),
      'x',
      (id) => names[id]!,
    );
    expect(text).toBe(
      [
        '[Rifter, x]',
        '',
        '[Empty Med slot]',
        'Web',
        '',
        'Gun, Ammo',
        '[Empty High slot]',
        '[Empty High slot]',
        'Web',
        '[Empty High slot]',
        '[Empty High slot]',
        'Gun',
        '',
        '[Empty Rig slot]',
        'Rig',
        '',
      ].join('\n'),
    );
  });

  it('链接编码可逆，中文也可以', () => {
    const text = '[Rifter, 测试 ~?]\n\nGun\n';
    expect(encodeEft(text)).not.toMatch(/[+/=]/);
    expect(decodeEft(encodeEft(text))).toBe(text);
  });
});
