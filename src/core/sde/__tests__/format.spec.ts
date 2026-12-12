// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formatAttributeValue, romanLevel } from '../format';

const en = 'en-US';

describe('formatAttributeValue', () => {
  it('unit 1（长度）：米，超过 10000 换成 km', () => {
    expect(formatAttributeValue(500, 1, en).text).toBe('500 m');
    expect(formatAttributeValue(12500, 1, en).text).toBe('12.5 km');
  });

  it('unit 3（秒）与 101（毫秒）', () => {
    expect(formatAttributeValue(30, 3, en).text).toBe('30 s');
    expect(formatAttributeValue(5000, 101, en).text).toBe('5 s');
  });

  it('unit 104（倍率）与 105（百分比）', () => {
    expect(formatAttributeValue(2.5, 104, en).text).toBe('2.5 x');
    expect(formatAttributeValue(7.5, 105, en).text).toBe('7.5 %');
  });

  it('unit 108（抗性）：0.4 → 60 %', () => {
    expect(formatAttributeValue(0.4, 108, en).text).toBe('60 %');
  });

  it('unit 109（修正百分比）：1.1 → +10 %，0.9 → -10 %', () => {
    expect(formatAttributeValue(1.1, 109, en).text).toBe('+10 %');
    expect(formatAttributeValue(0.9, 109, en).text).toBe('-10 %');
  });

  it('unit 111（反向修正百分比）', () => {
    expect(formatAttributeValue(0.25, 111, en).text).toBe('75 %');
  });

  it('unit 115 / 116 返回路由链接和占位文字', () => {
    const group = formatAttributeValue(25, 115, en);
    expect(group.text).toBe('#25');
    expect(group.link).toEqual({ name: 'group', params: { groupid: 25 } });

    const type = formatAttributeValue(587, 116, en);
    expect(type.text).toBe('#587');
    expect(type.link).toEqual({ name: 'types-showinfo', params: { typeid: 587 } });
  });

  it('unit 117（尺寸级别）', () => {
    expect(formatAttributeValue(1, 117, en).text).toBe('Small');
    expect(formatAttributeValue(4, 117, en).text).toBe('Extra Large');
  });

  it('unit 119 / 121 / 127', () => {
    expect(formatAttributeValue(182, 119, en).text).toBe('#182');
    expect(formatAttributeValue(12.5, 121, en).text).toBe('12.5 %');
    expect(formatAttributeValue(0.4, 127, en).text).toBe('40 %');
  });

  it('unit 137（布尔）与 139（加成）', () => {
    expect(formatAttributeValue(1, 137, en).text).toBe('Yes');
    expect(formatAttributeValue(0, 137, en).text).toBe('No');
    expect(formatAttributeValue(5, 139, en).text).toBe('+5');
  });

  it('unit 140（等级）', () => {
    expect(formatAttributeValue(4, 140, en).text).toBe('Level 4');
  });

  it('未知单位：数值 + 单位名，没有单位名时只显示数值', () => {
    expect(formatAttributeValue(10, 9999, en, 'HP').text).toBe('10 HP');
    expect(formatAttributeValue(10, 9999, en).text).toBe('10');
    expect(formatAttributeValue(10, undefined, en, 'HP').text).toBe('10 HP');
  });

  it('非有限值原样返回', () => {
    expect(formatAttributeValue(Number.NaN, 105, en).text).toBe('NaN');
  });
});

describe('romanLevel', () => {
  it('1~5 是罗马数字', () => {
    expect(romanLevel(1)).toBe('I');
    expect(romanLevel(5)).toBe('V');
  });

  it('超出范围退回数字', () => {
    expect(romanLevel(7)).toBe('7');
  });
});
