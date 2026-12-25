/** 星图上显示哪些名称、哪些连线变亮：和游戏里的星图一样分星域、星座、星系控制，只存在这台浏览器里 */
import type { GateGraph } from '@/core/sde/gateRoute';
import type { MapSystem } from '@/shared/route/types';

const KEY = 'map.labels';

/** 星域名称：不显示、只显示选中星系所在的、加上相邻的、全部 */
export const REGION_LABELS = ['none', 'selected', 'neighbours', 'all'] as const;
export type RegionLabels = (typeof REGION_LABELS)[number];

/** 选中星系时哪些连线变亮：只有它自己的、所在星座的、所在星域的 */
export const LIT_LINES = ['system', 'constellation', 'region'] as const;
export type LitLines = (typeof LIT_LINES)[number];

export interface LabelSettings {
  region: RegionLabels;
  constellation: boolean;
  system: boolean;
  /** 地标的名称 */
  landmark: boolean;
  lines: LitLines;
}
export const DEFAULT_LABELS: LabelSettings = {
  region: 'all',
  constellation: true,
  system: true,
  landmark: true,
  lines: 'constellation',
};

export const loadLabelSettings = (
  storage: Pick<Storage, 'getItem'> = localStorage,
): LabelSettings => {
  try {
    const value = (JSON.parse(storage.getItem(KEY) ?? '{}') ?? {}) as Partial<LabelSettings>;
    return {
      region: REGION_LABELS.find((id) => id === value.region) ?? DEFAULT_LABELS.region,
      constellation: value.constellation !== false,
      system: value.system !== false,
      landmark: value.landmark !== false,
      lines: LIT_LINES.find((id) => id === value.lines) ?? DEFAULT_LABELS.lines,
    };
  } catch {
    return DEFAULT_LABELS;
  }
};

export const saveLabelSettings = (
  value: LabelSettings,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void => {
  try {
    storage.setItem(KEY, JSON.stringify(value));
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
};

/** 有星门直接相连的星域 */
export function regionNeighbours(
  systems: ReadonlyMap<number, MapSystem>,
  graph: GateGraph,
): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (const [id, next] of graph) {
    const here = systems.get(id)?.regionID;
    for (const other of next) {
      const there = systems.get(other)?.regionID;
      if (!here || !there || here === there) continue;
      out.set(here, (out.get(here) ?? new Set()).add(there));
    }
  }
  return out;
}

/** 要显示名称的星域；undefined 表示全部 */
export function shownRegions(
  mode: RegionLabels,
  selected: number | undefined,
  neighbours: ReadonlyMap<number, ReadonlySet<number>>,
): ReadonlySet<number> | undefined {
  if (mode === 'all') return undefined;
  if (mode === 'none' || !selected) return new Set();
  return new Set([selected, ...(mode === 'neighbours' ? (neighbours.get(selected) ?? []) : [])]);
}
