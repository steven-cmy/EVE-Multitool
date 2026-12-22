/**
 * 星系着色方案：一张可扩展的列表。新增一种着色 = 在 COLORINGS 里加一项
 * （名称用 i18n 键 `map.color.<id>`），页面的下拉框和图例自动带上。
 */
import { securityColor } from './security';
import type { MapSystem } from './types';
import type { SourceKey, SourceValues } from './sources';
import { scaleColor, scaleLegend, type ScaleStep } from './scale';

export interface ColoringData {
  /** 所选时间段里每个星系的击杀数 */
  counts?: ReadonlyMap<number, number>;
  scale?: ScaleStep[];
  /** 已加载的数据源，没加载好的缺席 */
  sources: Partial<SourceValues>;
}

export interface Coloring {
  id: string;
  /** 需要先加载的数据源（见 sources.ts）；击杀数由页面按所选时间段另取，用 `counts` 声明 */
  needs?: (SourceKey | 'counts')[];
  color: (system: MapSystem, data: ColoringData) => string;
  /** 图例：[颜色, 文字或 i18n 键]；刻度随数据变的用函数 */
  legend?: [string, string][] | ((data: ColoringData) => [string, string][]);
}

const DIM = '#4a5160';
export const NPC_SOV_COLOR = '#d8a530';

/** 按 ID 打散成稳定、彼此区分得开的颜色 */
export const hashColor = (id: number): string =>
  `hsl(${Math.round((id * 137.508) % 360)}, 65%, ${50 + (id % 3) * 7}%)`;

export const COLORINGS: Coloring[] = [
  {
    id: 'security',
    color: (s) => securityColor(s.security),
    legend: [1, 0.7, 0.5, 0.4, 0.1, 0].map((v) => [securityColor(v), v.toFixed(1)]),
  },
  { id: 'region', color: (s) => hashColor(s.regionID) },
  {
    id: 'sovereignty',
    needs: ['sovereignty'],
    color: (s, { sources }) => {
      const owner = sources.sovereignty?.get(s.id);
      if (owner?.allianceID) return hashColor(owner.allianceID);
      return owner?.factionID || s.factionID ? NPC_SOV_COLOR : DIM;
    },
    legend: [
      [NPC_SOV_COLOR, 'map.sov.npc'],
      ['#7ab8ff', 'map.sov.player'],
      [DIM, 'map.sov.none'],
    ],
  },
  {
    id: 'kills',
    needs: ['counts'],
    color: (s, { counts, scale }) => scaleColor(scale ?? [], counts?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...scaleLegend(scale ?? [])],
  },
];
