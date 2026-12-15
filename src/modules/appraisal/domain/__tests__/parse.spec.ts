import { describe, expect, it } from 'vitest';
import { parseLines, parseQuantity } from '../parse';

const names = (text: string) => parseLines(text).lines.map((line) => line.name);

describe('parseLines / 格式', () => {
  it('制表符分隔（库存列表）', () => {
    const { lines } = parseLines('Tritanium\t1,000\tExtra');
    expect(lines[0]).toMatchObject({ name: 'Tritanium', quantity: 1000 });
  });

  it('制表符分隔且数量列为空时按 1 处理', () => {
    const { lines } = parseLines('Rifter\t\t');
    expect(lines[0]).toMatchObject({ name: 'Rifter', quantity: 1 });
  });

  it('数量 x 名称', () => {
    expect(parseLines('10 x Pyerite').lines[0]).toMatchObject({ name: 'Pyerite', quantity: 10 });
    expect(parseLines('10x Pyerite').lines[0]).toMatchObject({ name: 'Pyerite', quantity: 10 });
  });

  it('名称 x 数量', () => {
    expect(parseLines('Tritanium x 10').lines[0]).toMatchObject({
      name: 'Tritanium',
      quantity: 10,
    });
  });

  it('名称 数量（最后一段是数字）', () => {
    expect(parseLines('Tritanium 250').lines[0]).toMatchObject({
      name: 'Tritanium',
      quantity: 250,
    });
  });

  it('只有名称时数量为 1', () => {
    expect(parseLines('Pyerite').lines[0]).toMatchObject({ name: 'Pyerite', quantity: 1 });
  });

  it('中文名称', () => {
    expect(parseLines('三钛合金 x 500').lines[0]).toMatchObject({
      name: '三钛合金',
      quantity: 500,
    });
  });
});

describe('parseLines / 数量', () => {
  it('1,000 与 1.000 都解析成 1000', () => {
    expect(parseLines('Tritanium 1,000').lines[0]?.quantity).toBe(1000);
    expect(parseLines('Tritanium 1.000').lines[0]?.quantity).toBe(1000);
  });

  it('数量是 0 或负数时标记为错误', () => {
    expect(parseLines('Tritanium 0').lines[0]).toMatchObject({ error: 'quantity' });
    expect(parseLines('0 x Tritanium').lines[0]).toMatchObject({ error: 'quantity' });
    expect(parseLines('-5 x Tritanium').lines[0]).toMatchObject({ error: 'quantity' });
  });

  it('parseQuantity 只接受正整数', () => {
    expect(parseQuantity(' 1 000 ')).toBe(1000);
    // 一位或两位小数的小数部分舍去（见 go-evepraisal splitDecimal）
    expect(parseQuantity('1.5')).toBe(1);
    expect(parseQuantity('1.234')).toBe(1234);
    expect(parseQuantity('abc')).toBeUndefined();
    expect(parseQuantity('0')).toBeUndefined();
    expect(parseQuantity('50 m3')).toBeUndefined();
    expect(parseQuantity('10.82 m3')).toBeUndefined();
  });
});

describe('parseLines / 文本', () => {
  it('空行跳过', () => {
    const { lines } = parseLines('\n\nTritanium\n\n');
    expect(lines).toHaveLength(1);
  });

  it('行首行尾空格与 Windows 换行', () => {
    const { lines } = parseLines('  Tritanium 10  \r\n  Pyerite  \r\n');
    expect(lines.map((line) => line.name)).toEqual(['Tritanium', 'Pyerite']);
    expect(lines[0]?.quantity).toBe(10);
  });

  it('名称为空的制表符行会被当作名称处理，不会崩', () => {
    expect(names('\t100')).toEqual(['100']);
  });
});
