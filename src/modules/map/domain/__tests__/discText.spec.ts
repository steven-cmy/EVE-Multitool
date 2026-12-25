import { describe, expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { COLORINGS, NO_VALUE_COLOR, NPC_SOV_COLOR, type ColoringData } from '../coloring';
import { discDetail, discText, shortNumber } from '../discText';

const system = {
  id: 1,
  name: 'A',
  regionID: 10,
  constellationID: 20,
  factionID: 500001,
  security: 0.87,
  position: [0, 0, 0],
} as MapSystem;
const of = (id: string) => COLORINGS.find((c) => c.id === id)!;
const data = (extra: Partial<ColoringData>): ColoringData => ({ sources: {}, ...extra });
const both = (id: string, extra: Partial<ColoringData>) => [
  discText(system, of(id), data(extra)),
  discDetail(system, of(id), data(extra), 'en-US'),
];

it('数字长了就缩写，最多四个字', () => {
  expect([0.2, 1, 43, 999, 999.7, 1377, 9960, 24_600, 999_600, 2.35e9].map(shortNumber)).toEqual([
    '<1',
    '1',
    '43',
    '999',
    '1K',
    '1.4K',
    '10K',
    '25K',
    '1M',
    '2.4B',
  ]);
});

describe('圆里的数字和旁边的说明', () => {
  it('数量：圆里缩写，旁边写全；没有的圆里不写', () => {
    expect(both('activity', { values: new Map([[1, 1377]]) })).toEqual(['1.4K', '1,377']);
    expect(both('activity', { values: new Map() })).toEqual(['', '0']);
    expect(both('kills', { counts: new Map([[1, 7]]) })).toEqual(['7', '7']);
  });
  it('百分比、金额、安全等级、发展指数按各自的写法', () => {
    expect(both('industry', { values: new Map([[1, 0.1745]]) })).toEqual(['17.4', '17.45%']);
    expect(both('killValue', { values: new Map([[1, 1.234e9]]) })).toEqual(['1.2B', '1.23B ISK']);
    expect(both('security', {})).toEqual(['0.9', '0.9']);
    const development = { military: 3, industrial: 0, strategic: 1 };
    const sources = { sovereignty: new Map([[1, { development }]]) };
    expect(both('sovDevelopment', { sources, variant: 'military' })).toEqual(['3', '3']);
  });
  it('腐败和镇压：圆里写等级，旁边加上百分比', () => {
    const insurgency = new Map([
      [
        1,
        {
          factionID: 500010,
          corruption: { stage: 4, percent: 91.5 },
          suppression: { stage: 0, percent: 0.25 },
        },
      ],
    ]);
    expect(both('corruption', { insurgency })).toEqual([
      '4',
      { key: 'map.insurgency.stage', params: { stage: 4, percent: '91.5' } },
    ]);
    expect(both('suppression', { insurgency })[0]).toBe('0');
    expect(both('corruption', {})).toEqual(['', undefined]);
    const factions = new Map([[500010, 'Guristas Pirates']]);
    expect(both('insurgencies', { insurgency, factions })).toEqual(['', 'Guristas Pirates']);
  });
  it('不是数值的只在旁边写图例里的文字；数据没有加载时为空', () => {
    expect(of('sovereignty').color(system, data({}))).toBe(NPC_SOV_COLOR);
    expect(both('sovereignty', {})).toEqual(['', { key: 'map.sov.npc' }]);
    expect(of('incursions').color(system, data({}))).toBe(NO_VALUE_COLOR);
    expect(both('incursions', {})).toEqual(['', undefined]);
    expect(both('activity', {})).toEqual(['', undefined]);
  });
});
