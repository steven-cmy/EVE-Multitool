/**
 * 星系着色方案：一张可扩展的列表。新增一种着色 = 在 COLORINGS 里加一项
 * （名称用 i18n 键 `map.color.<id>`），页面的下拉框和图例自动带上。
 */
import { formatCompactPrice } from '@/shared/price/format';
import { securityColor } from '@/shared/route/security';
import type { MapSystem } from '@/shared/route/types';
import type { SourceKey, SourceValues } from './sources';
import { PLANET_KEYS } from '@/modules/pi';
import { HOLDING_KINDS } from './holdings';
import { scaleColor, scaleLegend, valueLegend, type ScaleStep } from './scale';

export interface ColoringData {
  /** 所选时间段里每个星系的击杀数 */
  counts?: ReadonlyMap<number, number>;
  scale?: ScaleStep[];
  /** 已加载的数据源，没加载好的缺席 */
  sources: Partial<SourceValues>;
  /** 当前选的变体（见 Coloring.variants） */
  variant?: string;
  /** Coloring.values 的结果；页面据此算 scale */
  values?: ReadonlyMap<number, number>;
}

/**
 * 合并成一个星座或星域时怎么算（说明用 i18n 键 `map.group.merge.<merge>`）：
 * 合计、平均、按合计的击杀数重算倍数；分类的取占星系最多的一类，或图例里最前、最后的一类
 */
export type Merge = 'sum' | 'average' | 'ratio' | 'most' | 'first' | 'last';

export interface Coloring {
  id: string;
  /** 不写表示同一个星座或星域里的星系颜色本来就相同 */
  merge?: Merge;
  /** 需要先加载的数据源（见 sources.ts）；击杀数由页面按所选时间段另取，用 `counts` 声明 */
  needs?: (SourceKey | 'counts')[];
  /** 同一种着色的几个取值（下拉里的子选项，名称用 i18n 键 `map.variant.<id>.<变体>`），第一个是默认 */
  variants?: string[];
  /** 连续数值型着色：给出每个星系的值，页面按分位数分档，颜色用 data.scale */
  values?: (
    sources: Partial<SourceValues>,
    variant: string,
  ) => ReadonlyMap<number, number> | undefined;
  color: (system: MapSystem, data: ColoringData) => string;
  /** 图例：[颜色, 文字或 i18n 键]；刻度随数据变的用函数 */
  legend?: [string, string][] | ((data: ColoringData) => [string, string][]);
}

const DIM = '#4a5160';
export const NPC_SOV_COLOR = '#d8a530';

/** 按 ID 打散成稳定、彼此区分得开的颜色 */
export const hashColor = (id: number): string =>
  `hsl(${Math.round((id * 137.508) % 360)}, 65%, ${50 + (id % 3) * 7}%)`;

const levelColor = (level: number) =>
  ['#2b3340', '#3c5a8a', '#3f8fb5', '#47c2a0', '#c9d94a', '#ff9f43'][level] ?? DIM;
const FACTION_COLORS: Record<number, [bright: string, dim: string]> = {
  500001: ['#4a90d9', '#2c4a6b'],
  500002: ['#d9534f', '#6b2f2d'],
  500003: ['#e0b82e', '#6b5a1c'],
  500004: ['#4caf6a', '#2a5a3a'],
};
const CAMPAIGN_COLORS: Record<string, string> = {
  tcu_defense: '#35e0ff',
  ihub_defense: '#ff4fd8',
  station_defense: '#ffc21a',
  station_freeport: '#7ae582',
};
const HOUR = 3_600_000;
const compactIsk = (value: number) => formatCompactPrice(value);

export const COLORINGS: Coloring[] = [
  {
    id: 'security',
    merge: 'average',
    color: (s) => securityColor(s.security),
    legend: [1, 0.7, 0.5, 0.4, 0.1, 0].map((v) => [securityColor(v), v.toFixed(1)]),
  },
  { id: 'region', color: (s) => hashColor(s.regionID) },
  {
    id: 'sovereignty',
    merge: 'most',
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
    id: 'incursions',
    merge: 'first',
    needs: ['incursions'],
    color: (s, { sources }) => {
      const row = sources.incursions?.get(s.id);
      return row ? (row.role === 'staging' ? '#ff3b3b' : '#ff9f43') : DIM;
    },
    legend: [
      ['#ff3b3b', 'map.incursion.staging'],
      ['#ff9f43', 'map.incursion.infested'],
      [DIM, 'map.incursion.none'],
    ],
  },
  {
    id: 'factionWarfare',
    merge: 'most',
    needs: ['factionWarfare'],
    color: (s, { sources }) => {
      const row = sources.factionWarfare?.get(s.id);
      const pair = row && FACTION_COLORS[row.occupier];
      if (!row || !pair) return DIM;
      return row.contested === 'uncontested' ? pair[1] : pair[0];
    },
    legend: [
      [FACTION_COLORS[500001]![0], 'map.fw.caldari'],
      [FACTION_COLORS[500002]![0], 'map.fw.minmatar'],
      [FACTION_COLORS[500003]![0], 'map.fw.amarr'],
      [FACTION_COLORS[500004]![0], 'map.fw.gallente'],
      ['#8a8f99', 'map.fw.dimNote'],
    ],
  },
  {
    id: 'sovCampaigns',
    merge: 'first',
    needs: ['sovCampaigns'],
    color: (s, { sources }) => {
      const type = sources.sovCampaigns?.get(s.id)?.[0]?.type;
      return (type && CAMPAIGN_COLORS[type]) || DIM;
    },
    legend: Object.entries(CAMPAIGN_COLORS).map(([type, color]) => [color, `map.campaign.${type}`]),
  },
  {
    id: 'sovWindow',
    merge: 'first',
    needs: ['sovereignty'],
    color: (s, { sources }) => {
      const window = sources.sovereignty?.get(s.id)?.vulnerability;
      const sov = sources.sovereignty?.get(s.id);
      if (!sov?.allianceID) return DIM;
      if (!window) return '#ff3b3b';
      const now = Date.now();
      const start = Date.parse(window.start);
      const end = Date.parse(window.end);
      if (start <= now && now < end) return '#ff3b3b';
      if (start > now && start - now < 6 * HOUR) return '#ff9f43';
      if (start > now && start - now < 24 * HOUR) return '#ffd54a';
      return '#6f8fb5';
    },
    legend: [
      ['#ff3b3b', 'map.window.now'],
      ['#ff9f43', 'map.window.soon6'],
      ['#ffd54a', 'map.window.soon24'],
      ['#6f8fb5', 'map.window.later'],
      [DIM, 'map.sov.none'],
    ],
  },
  {
    id: 'sovDevelopment',
    merge: 'last',
    needs: ['sovereignty'],
    variants: ['military', 'industrial', 'strategic'],
    color: (s, { sources, variant }) => {
      const dev = sources.sovereignty?.get(s.id)?.development;
      return dev ? levelColor(dev[variant as keyof typeof dev] ?? 0) : DIM;
    },
    legend: [0, 1, 2, 3, 4, 5].map((level) => [levelColor(level), String(level)]),
  },
  {
    id: 'industry',
    merge: 'average',
    needs: ['industry'],
    variants: [
      'manufacturing',
      'reaction',
      'copying',
      'invention',
      'researching_time_efficiency',
      'researching_material_efficiency',
    ],
    values: (sources, variant) => {
      const rows = sources.industry;
      if (!rows) return undefined;
      return new Map([...rows].map(([id, costs]) => [id, costs[variant] ?? 0]));
    },
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [
      [DIM, '0'],
      ...valueLegend(scale ?? [], (v) => `${(v * 100).toFixed(2)}%`),
    ],
  },
  {
    id: 'planetTypes',
    merge: 'sum',
    needs: ['planetTypes'],
    variants: [...PLANET_KEYS],
    values: (sources, variant) => {
      const rows = sources.planetTypes;
      if (!rows) return undefined;
      return new Map(
        [...rows].map(([id, counts]) => [id, counts[variant as keyof typeof counts] ?? 0]),
      );
    },
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...scaleLegend(scale ?? [])],
  },
  {
    id: 'activity',
    merge: 'sum',
    needs: ['kills', 'jumps'],
    variants: ['ships', 'pods', 'npc', 'jumps'],
    values: (sources, variant) => {
      if (variant === 'jumps') return sources.jumps;
      const kills = sources.kills;
      if (!kills) return undefined;
      const field = variant === 'ships' ? 'ships' : variant === 'pods' ? 'pods' : 'npc';
      return new Map([...kills].map(([id, k]) => [id, k[field]]));
    },
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...scaleLegend(scale ?? [])],
  },
  {
    // NPC 空间站数；数值由页面给
    id: 'stations',
    merge: 'sum',
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...scaleLegend(scale ?? [])],
  },
  {
    // 近 24 小时或 7 天损失的 ISK（后端 /v1/kills/heat）；数值由页面给
    id: 'killValue',
    merge: 'sum',
    variants: ['24', '168'],
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...valueLegend(scale ?? [], (v) => compactIsk(v))],
  },
  {
    // 近 24 小时击杀数相对 7 天日均的倍数（后端 /v1/kills/heat）；数值由页面给
    id: 'killTrend',
    merge: 'ratio',
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '—'], ...valueLegend(scale ?? [], (v) => `×${v.toFixed(1)}`)],
  },
  {
    id: 'mine',
    merge: 'sum',
    // 数值由页面按登录角色的财产给（useHoldings），这里只管上色
    variants: [...HOLDING_KINDS],
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale, variant }) => [
      [DIM, '0'],
      ...(variant === 'assetValue'
        ? valueLegend(scale ?? [], (v) => compactIsk(v))
        : scaleLegend(scale ?? [])),
    ],
  },
  {
    id: 'entity',
    merge: 'sum',
    // 数值由页面按所选角色、军团或联盟给（EntityHeat），这里只管上色
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...scaleLegend(scale ?? [])],
  },
  {
    id: 'kills',
    merge: 'sum',
    needs: ['counts'],
    color: (s, { counts, scale }) => scaleColor(scale ?? [], counts?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...scaleLegend(scale ?? [])],
  },
];

export type ColorGroupID =
  'space' | 'statistics' | 'planets' | 'industry' | 'conflict' | 'sovereignty' | 'personal';
export interface ColorGroup {
  id: ColorGroupID;
  colorings: readonly string[];
}
/** 图下方按类别选着色；顺序参照游戏里的筛选栏 */
export const COLOR_GROUPS: readonly ColorGroup[] = [
  { id: 'space', colorings: ['security', 'region'] },
  {
    id: 'statistics',
    colorings: ['stations', 'kills', 'activity', 'killValue', 'killTrend', 'entity'],
  },
  { id: 'planets', colorings: ['planetTypes'] },
  { id: 'industry', colorings: ['industry'] },
  { id: 'conflict', colorings: ['factionWarfare', 'incursions'] },
  {
    id: 'sovereignty',
    colorings: ['sovereignty', 'sovWindow', 'sovDevelopment', 'sovCampaigns'],
  },
  { id: 'personal', colorings: ['mine'] },
];
export const groupOfColoring = (id: string): ColorGroup =>
  COLOR_GROUPS.find((group) => group.colorings.includes(id)) ?? COLOR_GROUPS[0]!;

/** 合并后的点的颜色。数值型的，`data` 里已经有按星座、星域合并好的数值（见 grouping.ts） */
export function groupColor(
  coloring: Coloring,
  group: MapSystem,
  members: readonly MapSystem[],
  data: ColoringData,
): string {
  const { merge, legend } = coloring;
  if (merge !== 'most' && merge !== 'first' && merge !== 'last') return coloring.color(group, data);
  const tally = new Map<string, number>();
  for (const system of members) {
    const color = coloring.color(system, data);
    if (color !== DIM) tally.set(color, (tally.get(color) ?? 0) + 1);
  }
  if (!tally.size) return DIM;
  if (merge === 'most') return [...tally].sort((a, b) => b[1] - a[1])[0]![0];
  const order = (typeof legend === 'function' ? legend(data) : (legend ?? [])).map(([c]) => c);
  const found = order.filter((color) => tally.has(color));
  return (merge === 'first' ? found[0] : found[found.length - 1]) ?? DIM;
}
