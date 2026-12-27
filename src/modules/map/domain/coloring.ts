/**
 * 星系着色方案：一张可扩展的列表。新增一种着色 = 在 COLORINGS 里加一项
 * （名称用 i18n 键 `map.color.<id>`），页面的下拉框和图例自动带上。
 */
import { formatCompactPrice } from '@/shared/price/format';
import { securityColor } from '@/shared/route/security';
import type { MapSystem } from '@/shared/route/types';
import { STATION_SERVICES } from '@/shared/route/universe';
import { advantageLeads } from './advantage';
import { bulwarkOf, FRONTS, type Front } from './frontlines';
import type { SovereigntyChange } from './history';
import type { SystemInsurgency } from './insurgency';
import type { SourceKey, SourceValues } from './sources';
import { PLANET_KEYS } from '@/modules/pi';
import { DEAD_PLANETS } from './sources';
import { HOLDING_KINDS } from './holdings';
import { ORE_KEYS, ORES, type OreKey } from './ores';
import { STANDING_BANDS, standingColor } from './personal';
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
  /** 数值只覆盖了一部分时间：没有数值的不能当成 0 */
  partial?: boolean;
  /** 图例要写名字的 NPC 势力 */
  factions?: ReadonlyMap<number, string>;
  /** 安全等级 -0.1 到 -1.0 各用一种颜色 */
  splitNull?: boolean;
  /** 海盗入侵；没有可用的数据时为空 */
  insurgency?: ReadonlyMap<number, SystemInsurgency>;
  /** 势力战争星系的前线类型；占领情况还没加载时为空 */
  fronts?: ReadonlyMap<number, Front>;
  /** 有堵门的星系和颜色；合并后的点也在里面 */
  camps?: ReadonlyMap<number, string>;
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
  /** 图例：[颜色（一行可以有几个）, 文字或 i18n 键]；刻度随数据变的用函数 */
  legend?: [string | string[], string][] | ((data: ColoringData) => [string, string][]);
  /** 合并时颜色的先后，不写就按图例 */
  order?: string[];
  /** 图例是随数据变的名单，不是从低到高的刻度 */
  list?: boolean;
}

/** 没有数值的星系 */
export const NO_VALUE_COLOR = '#4a5160';
const DIM = NO_VALUE_COLOR;
const IN_RANGE = '#35e0ff';
export const NPC_SOV_COLOR = '#d8a530';

/** 恒星的光谱型，从热到冷 */
const STAR_COLORS: Record<string, string> = {
  O: '#5b8cff',
  B: '#8fb8ff',
  A: '#c9dcff',
  F: '#ffffff',
  G: '#ffe45c',
  K: '#ff9a3c',
  M: '#ff4f3d',
};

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
const PIRATE_COLORS: Record<number, string> = { 500010: '#ff5a4d', 500011: '#a78bfa' };
const pirateColor = (faction: number) => PIRATE_COLORS[faction] ?? hashColor(faction);
/** 0 到 5 级；游戏里腐败是橙色，镇压用蓝色分开 */
const CORRUPTION_COLORS = ['#75654c', '#ffe08a', '#ffc04d', '#ff9a2e', '#ff6a1f', '#ff2d2d'];
const SUPPRESSION_COLORS = ['#526878', '#bfe9f7', '#86d3f0', '#4fb4ea', '#2f8fe3', '#3f63ff'];
const stageColoring = (id: 'corruption' | 'suppression', colors: string[]): Coloring => ({
  id,
  merge: 'last',
  color: (s, { insurgency }) => colors[insurgency?.get(s.id)?.[id].stage ?? -1] ?? NO_VALUE_COLOR,
  legend: [
    [NO_VALUE_COLOR, 'map.insurgency.none'],
    ...colors.map((color, stage): [string, string] => [color, String(stage)]),
  ],
});
const MILITIAS: Record<string, number> = {
  caldari: 500001,
  minmatar: 500002,
  amarr: 500003,
  gallente: 500004,
};
/** 游戏星图的颜色，依次是前线、指挥运作、后方、壁垒 */
const FRONT_COLORS: Record<number, string[]> = {
  500003: ['#e1be12', '#9f6b06', '#623a02', '#3c3324'],
  500001: ['#05d5ec', '#0288b9', '#063f7d', '#182c50'],
  500004: ['#29f15b', '#00b579', '#006655', '#1c3a38'],
  500002: ['#ff1c33', '#a70624', '#670f20', '#411b26'],
};
/** 占领方领先多少，从多到少；最后一档是对方领先 50 以上 */
const LEADS: [min: number, color: string, label: string][] = [
  [50, '#2f7fe0', 'map.advantage.band.occupierFar'],
  [1, '#86b8ee', 'map.advantage.band.occupier'],
  [0, '#d9dde3', 'map.advantage.band.even'],
  [-49, '#ffa64d', 'map.advantage.band.attacker'],
  [-100, '#ff3b2f', 'map.advantage.band.attackerFar'],
];
const DAY = 86_400_000;
/** 占领了不到几天 */
const CLAIM_AGES: [days: number, color: string, label: string][] = [
  [1, '#ff3b3b', 'map.claimed.day'],
  [7, '#ff9f43', 'map.claimed.week'],
  [30, '#ffd54a', 'map.claimed.month'],
  [90, '#6f8fb5', 'map.claimed.quarter'],
];
/** 数值不全或没取到时，灰色不代表 0 */
const partialLegend = ({ scale, partial, values }: ColoringData): [string, string][] => [
  [NO_VALUE_COLOR, values && !partial ? '0' : '—'],
  ...scaleLegend(scale ?? []),
];
const claimAge = (at: number) =>
  CLAIM_AGES.find(([days]) => Date.now() - at < days * DAY)?.[1] ?? NO_VALUE_COLOR;
const claimLegend = CLAIM_AGES.map(([, color, label]): [string, string] => [color, label]);
/** 按最近一次符合条件的主权变更上色 */
const sovHistory = (id: string, counts: (row: SovereigntyChange) => boolean): Coloring => ({
  id,
  merge: 'first',
  needs: ['sovChanges'],
  color: (s, { sources }) =>
    claimAge((sources.sovChanges?.systems.get(s.id)?.find(counts)?.at ?? 0) * 1000),
  legend: claimLegend,
});
/** NPC 势力占领的星系；联盟占领的不算 */
export const npcOwner = (s: MapSystem, sources: Partial<SourceValues>): number => {
  const owner = sources.sovereignty?.get(s.id);
  return owner?.allianceID ? 0 : owner?.factionID || s.factionID;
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
    color: (s, { splitNull }) => securityColor(s.security, splitNull),
    legend: ({ splitNull }) =>
      Array.from({ length: splitNull ? 21 : 11 }, (_, i) => {
        const security = (splitNull ? i - 10 : i) / 10;
        return [securityColor(security, splitNull), security.toFixed(1)];
      }),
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
    variants: ['all', ...Object.keys(MILITIAS)],
    color: (s, { sources, variant = 'all' }) => {
      const row = sources.factionWarfare?.get(s.id);
      const pair = row && FACTION_COLORS[row.occupier];
      if (!row || !pair || (variant !== 'all' && MILITIAS[variant] !== row.occupier)) return DIM;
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
    // 进攻方的胜利点占多少
    id: 'warzone',
    merge: 'average',
    needs: ['factionWarfare'],
    values: ({ factionWarfare }) =>
      factionWarfare &&
      new Map([...factionWarfare].map(([id, r]) => [id, (r.points / r.threshold) * 100])),
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [
      [DIM, '0'],
      ...valueLegend(scale ?? [], (v) => `${v.toFixed(v < 1 ? 1 : 0)}%`),
    ],
  },
  {
    id: 'fronts',
    merge: 'first',
    needs: ['factionWarfare'],
    order: FRONTS.flatMap((_, i) => Object.values(FRONT_COLORS).map((colors) => colors[i]!)),
    color: (s, { fronts, sources }) => {
      const front = fronts?.get(s.id);
      const faction = sources.factionWarfare?.get(s.id)?.occupier ?? bulwarkOf(s.id);
      return (front && FRONT_COLORS[faction ?? 0]?.[FRONTS.indexOf(front)]) || DIM;
    },
    legend: [
      [FRONT_COLORS[500003]!, 'map.fw.amarr'],
      [FRONT_COLORS[500001]!, 'map.fw.caldari'],
      [FRONT_COLORS[500004]!, 'map.fw.gallente'],
      [FRONT_COLORS[500002]!, 'map.fw.minmatar'],
      [[], 'map.front.order'],
      [DIM, 'map.front.none'],
    ],
  },
  {
    // 占领方的优势值减去对方的
    id: 'advantage',
    merge: 'average',
    needs: ['factionWarfare', 'advantage'],
    values: ({ factionWarfare, advantage }) =>
      factionWarfare && advantage && advantageLeads(factionWarfare, advantage),
    color: (s, { values }) => {
      const lead = values?.get(s.id);
      // 合并后的平均值不是整数
      return lead === undefined ? DIM : LEADS.find(([min]) => Math.round(lead) >= min)![1];
    },
    legend: [
      ...LEADS.map(([, color, label]): [string, string] => [color, label]),
      [DIM, 'map.front.none'],
    ],
  },
  {
    // 哪个海盗势力在入侵
    id: 'insurgencies',
    merge: 'most',
    color: (s, { insurgency }) => {
      const row = insurgency?.get(s.id);
      return row ? pirateColor(row.factionID) : DIM;
    },
    list: true,
    legend: ({ factions }) => [
      ...[...(factions ?? [])].map(([id, name]): [string, string] => [pirateColor(id), name]),
      [DIM, 'map.insurgency.none'],
    ],
  },
  stageColoring('corruption', CORRUPTION_COLORS),
  stageColoring('suppression', SUPPRESSION_COLORS),
  {
    id: 'factions',
    merge: 'most',
    needs: ['sovereignty'],
    list: true,
    color: (s, { sources }) => {
      const faction = npcOwner(s, sources);
      return faction ? hashColor(faction) : DIM;
    },
    legend: ({ factions }) => [...(factions ?? [])].map(([id, name]) => [hashColor(id), name]),
  },
  {
    id: 'sovGain',
    merge: 'first',
    needs: ['sovereignty'],
    color: (s, { sources }) =>
      claimAge(Date.parse(sources.sovereignty?.get(s.id)?.claimedSince ?? '')),
    legend: claimLegend,
  },
  sovHistory('sovChanges', () => true),
  sovHistory('sovLoss', (row) => !!row.fromAllianceId),
  {
    // 星门上的标记和图例由页面画
    id: 'camps',
    color: (s, { camps }) => camps?.get(s.id) ?? DIM,
  },
  {
    // 自己要避开的星系；由页面给
    id: 'avoid',
    merge: 'sum',
    color: (s, { values }) => (values?.get(s.id) ? '#ff3b3b' : DIM),
    legend: [['#ff3b3b', 'map.avoided']],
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
    id: 'skyhooks',
    merge: 'first',
    needs: ['skyhooks'],
    color: (s, { sources }) => {
      const now = Date.now();
      const next = sources.skyhooks?.get(s.id)?.find((row) => Date.parse(row.end) > now);
      if (!next) return DIM;
      return Date.parse(next.start) <= now ? '#ff3b3b' : '#ff9f43';
    },
    legend: [
      ['#ff3b3b', 'map.skyhook.now'],
      ['#ff9f43', 'map.skyhook.soon'],
      [DIM, 'map.skyhook.none'],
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
    variants: [...PLANET_KEYS, ...Object.keys(DEAD_PLANETS)],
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
    // 小行星带里这种矿石的小行星数
    id: 'ore',
    merge: 'sum',
    needs: ['ores'],
    variants: [...ORE_KEYS],
    values: ({ ores }, variant) =>
      ores &&
      new Map([...ores].map(([id, counts]) => [id, counts.get(ORES[variant as OreKey][0]) ?? 0])),
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: ({ scale }) => [[DIM, '0'], ...scaleLegend(scale ?? [])],
  },
  {
    id: 'activity',
    merge: 'sum',
    needs: ['kills', 'jumps'],
    // 24 小时的来自后端，数值由页面给
    variants: ['jumps', 'ships', 'ships24', 'pods', 'pods24', 'npc'],
    values: (sources, variant) => {
      if (variant.endsWith('24')) return undefined;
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
    // 近 24 小时被毁的海盗和警察舰船，后端每小时存一份相加
    id: 'npcDay',
    merge: 'sum',
    needs: ['npcDay'],
    values: ({ npcDay }) => npcDay?.systems,
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: partialLegend,
  },
  {
    // 参加势力战争的角色损失的舰船（后端 /v1/kills/heat）；数值由页面给
    id: 'militiaShips',
    merge: 'sum',
    variants: ['1', '24'],
    color: (s, { values, scale }) => scaleColor(scale ?? [], values?.get(s.id) ?? 0, DIM),
    legend: partialLegend,
  },
  {
    id: 'starColor',
    merge: 'most',
    color: ({ star }) => STAR_COLORS[star ?? ''] ?? DIM,
    list: true,
    legend: Object.entries(STAR_COLORS).map(([type, color]) => [color, type]),
  },
  {
    // 有这种服务的 NPC 空间站数；数值由页面给
    id: 'services',
    merge: 'sum',
    variants: [...STATION_SERVICES],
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
    color: (s, { values, scale, variant }) => {
      const value = values?.get(s.id);
      if (variant === 'standings') return value === undefined ? DIM : standingColor(value);
      if (variant === 'scanRange') return value ? IN_RANGE : DIM;
      return scaleColor(scale ?? [], value ?? 0, DIM);
    },
    legend: ({ scale, variant, partial }) => {
      if (variant === 'standings')
        return [
          ...STANDING_BANDS.map(([, color, label]): [string, string] => [color, label]),
          [DIM, 'map.sov.none'],
        ];
      if (variant === 'scanRange')
        return [
          [IN_RANGE, 'map.scan.in'],
          [DIM, 'map.scan.out'],
        ];
      return [
        [DIM, partial ? '—' : '0'],
        ...(variant === 'assetValue'
          ? valueLegend(scale ?? [], (v) => compactIsk(v))
          : scaleLegend(scale ?? [])),
      ];
    },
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
  const order =
    coloring.order ??
    (typeof legend === 'function' ? legend(data) : (legend ?? [])).flatMap(([c]) => c);
  const found = order.filter((color) => tally.has(color));
  return (merge === 'first' ? found[0] : found[found.length - 1]) ?? DIM;
}
