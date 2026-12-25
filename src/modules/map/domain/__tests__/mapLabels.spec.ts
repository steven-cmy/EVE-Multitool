import { describe, expect, it } from 'vitest';
import { buildGateGraph } from '@/core/sde/gateRoute';
import type { MapSystem } from '@/shared/route/types';
import {
  DEFAULT_LABELS,
  loadLabelSettings,
  regionNeighbours,
  saveLabelSettings,
  shownRegions,
} from '../mapLabels';

const systems = new Map(
  [
    [1, 10],
    [2, 10],
    [3, 20],
    [4, 30],
  ].map(([id, regionID]) => [id, { id, regionID } as MapSystem]),
);
const neighbours = regionNeighbours(
  systems,
  buildGateGraph([
    [1, 2],
    [2, 3],
    [3, 4],
  ]),
);

describe('星图名称设置', () => {
  it('存下来再读回；坏数据用默认', () => {
    let saved = '';
    const value = {
      region: 'neighbours',
      constellation: false,
      system: true,
      landmark: false,
      links: 'region',
    } as const;
    saveLabelSettings(value, { setItem: (_, text) => void (saved = text) });
    expect(loadLabelSettings({ getItem: () => saved })).toEqual(value);
    expect(loadLabelSettings({ getItem: () => '{' })).toEqual(DEFAULT_LABELS);
    expect(loadLabelSettings({ getItem: () => '{"region":"x"}' })).toEqual(DEFAULT_LABELS);
  });
  it('相邻星域看星门；没选星系时只有“全部”显示星域名', () => {
    expect([...neighbours.get(20)!].sort()).toEqual([10, 30]);
    expect(shownRegions('all', 10, neighbours)).toBeUndefined();
    expect(shownRegions('none', 10, neighbours)).toEqual(new Set());
    expect(shownRegions('selected', 10, neighbours)).toEqual(new Set([10]));
    expect(shownRegions('neighbours', 10, neighbours)).toEqual(new Set([10, 20]));
    expect(shownRegions('neighbours', undefined, neighbours)).toEqual(new Set());
  });
});
