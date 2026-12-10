import { describe, expect, it } from 'vitest';
import { formatStat, resistance } from '../format';

describe('formatStat（对齐 pyfa 属性面板）', () => {
  it('HP 用 3 位有效数字 + k', () => {
    expect(formatStat(9140, 'hp')).toBe('9.14k');
    expect(formatStat(21300, 'hp')).toBe('21.3k');
    expect(formatStat(222094, 'hp')).toBe('222k');
    expect(formatStat(975, 'hp')).toBe('975');
  });

  it('距离：米或 km（3 位有效数字）', () => {
    expect(formatStat(152, 'distance')).toBe('152 m');
    expect(formatStat(56150, 'distance')).toBe('56.2 km');
    expect(formatStat(131625, 'distance')).toBe('132 km');
  });

  it('百分比取整', () => {
    expect(formatStat(0.475, 'percent')).toBe('48%');
    expect(formatStat(0.76, 'percent')).toBe('76%');
    expect(formatStat(1, 'percent')).toBe('100%');
  });

  it('普通数字与整数', () => {
    expect(formatStat(27.6, 'number')).toBe('27.6');
    expect(formatStat(2637, 'integer')).toBe('2,637');
    expect(formatStat(659.357, 'integer')).toBe('659');
  });

  it('速度、时间、倍率、维修速率', () => {
    expect(formatStat(219, 'speed')).toBe('219 m/s');
    expect(formatStat(9.99, 'time')).toBe('10 s');
    expect(formatStat(0.3366, 'multiplier')).toBe('0.3366x');
    expect(formatStat(822.49, 'rate')).toBe('822 EHP/s');
    expect(formatStat(46401, 'rate')).toBe('46.4k EHP/s');
  });

  it('非有限值显示破折号', () => {
    expect(formatStat(Number.NaN, 'hp')).toBe('—');
    expect(formatStat(Number.POSITIVE_INFINITY, 'speed')).toBe('—');
  });
});

describe('resistance', () => {
  it('抗性 = 1 - 共振值，并夹到 0～1', () => {
    expect(resistance(0.525)).toBeCloseTo(0.475, 6);
    expect(resistance(0)).toBe(1);
    expect(resistance(1)).toBe(0);
    expect(resistance(undefined)).toBe(0);
  });
});
