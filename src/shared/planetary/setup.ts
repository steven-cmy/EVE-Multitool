/**
 * 行星开发工具所有面板共用的一份配置（技能来源、税、目标、手填星球数量、提取器参数），改动即写回本机存储。
 */
import { effectScope, reactive, watch } from 'vue';
import { PLANET_KEYS, type PlanetKey } from './planets';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';

/** make：自己生产（P0 即自己提取）；buy：从市场买来运进殖民地 */
export type Mode = 'make' | 'buy';

export const STORAGE_KEY = 'pi-setup-v1';

export type PiTab = 'recipe' | 'planet' | 'colonies' | 'extractor';
export type RecipeView = 'flow' | 'table';
export const PI_TABS: PiTab[] = ['recipe', 'planet', 'colonies', 'extractor'];

export interface PiSetup {
  tab: PiTab;
  /** 配方页的呈现：流程图（原材料在左、产物在右）或表格 */
  recipeView: RecipeView;
  profileId: string;
  profileChosen: boolean;
  manualLevels: Record<number, number>;
  /** 目标产物 typeID；undefined = 还没选 */
  target: number | undefined;
  /** 每小时数量；undefined = 一座目标工厂满负荷 */
  rate: number | undefined;
  taxMode: 'manual' | 'highsec';
  /** manual：海关税率（%）；highsec：玩家自设的那一部分（%） */
  taxPercent: number;
  viaCommandCenter: boolean;
  exportTarget: boolean;
  /** 自己提取的 P0 怎么估值：零成本，或按市价 */
  rawValue: 'zero' | 'market';
  /** 用户手动改过的 买 / 自产（没改的用推荐） */
  modes: Record<number, Mode>;
  /** 用户手动改过的“在别的星球做（要缴进出口税）” */
  shipped: Record<number, boolean>;
  /** 每个 ECU 每小时能提取多少 P0（估计） */
  extractPerEcu: number;
  headsPerEcu: number;
  planetCounts: Record<PlanetKey, number>;
  systemId: number | undefined;
  rangeKind: 'jumps' | 'ly';
  rangeValue: number;
  extractor: { qty: number; cycleMinutes: number; durationHours: number; heads: number };
}

const zeroCounts = (): Record<PlanetKey, number> =>
  Object.fromEntries(PLANET_KEYS.map((key) => [key, 0])) as Record<PlanetKey, number>;

export const DEFAULT_PI_SETUP: PiSetup = {
  tab: 'recipe',
  recipeView: 'flow',
  profileId: MANUAL_SOURCE_ID,
  profileChosen: false,
  manualLevels: {},
  target: undefined,
  rate: undefined,
  taxMode: 'manual',
  taxPercent: 10,
  viaCommandCenter: false,
  exportTarget: true,
  rawValue: 'zero',
  modes: {},
  shipped: {},
  extractPerEcu: 6000,
  headsPerEcu: 5,
  planetCounts: zeroCounts(),
  systemId: undefined,
  rangeKind: 'jumps',
  rangeValue: 0,
  extractor: { qty: 6965, cycleMinutes: 30, durationHours: 47.5, heads: 1 },
};

const num = (value: unknown, fallback: number, min = 0, max = Infinity) =>
  Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.min(max, Math.max(min, Number(value))) : fallback;
const optional = (value: unknown) =>
  Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
const record = <T>(value: unknown, ok: (v: unknown) => v is T): Record<number, T> =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' ? (value as Record<string, unknown>) : {}).filter(
      ([key, v]) => Number.isInteger(Number(key)) && ok(v),
    ),
  ) as Record<number, T>;

export const parseSetup = (raw: unknown): PiSetup => {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const counts = zeroCounts();
  const rawCounts = (p.planetCounts ?? {}) as Record<string, unknown>;
  for (const key of PLANET_KEYS) counts[key] = Math.floor(num(rawCounts[key], 0, 0, 999));
  const ex = (p.extractor ?? {}) as Record<string, unknown>;
  return {
    tab: PI_TABS.includes(p.tab as PiTab) ? (p.tab as PiTab) : 'recipe',
    recipeView: p.recipeView === 'table' ? 'table' : 'flow',
    profileId: typeof p.profileId === 'string' ? p.profileId : MANUAL_SOURCE_ID,
    profileChosen: p.profileChosen === true,
    manualLevels: record(p.manualLevels, (v): v is number => typeof v === 'number'),
    target: optional(p.target),
    rate: optional(p.rate),
    taxMode: p.taxMode === 'highsec' ? 'highsec' : 'manual',
    taxPercent: num(p.taxPercent, 10, 0, 100),
    viaCommandCenter: p.viaCommandCenter === true,
    exportTarget: p.exportTarget !== false,
    rawValue: p.rawValue === 'market' ? 'market' : 'zero',
    modes: record(p.modes, (v): v is Mode => v === 'make' || v === 'buy'),
    shipped: record(p.shipped, (v): v is boolean => typeof v === 'boolean'),
    extractPerEcu: num(p.extractPerEcu, 6000, 1),
    headsPerEcu: Math.floor(num(p.headsPerEcu, 5, 1, 10)),
    planetCounts: counts,
    systemId: optional(p.systemId),
    rangeKind: p.rangeKind === 'ly' ? 'ly' : 'jumps',
    rangeValue: num(p.rangeValue, 0, 0, 20),
    extractor: {
      qty: num(ex.qty, 6965, 1),
      cycleMinutes: num(ex.cycleMinutes, 30, 1),
      durationHours: num(ex.durationHours, 47.5, 0.5),
      heads: Math.floor(num(ex.heads, 1, 1, 10)),
    },
  };
};

const read = (): PiSetup => {
  try {
    return parseSetup(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return parseSetup(undefined);
  }
};

let shared: PiSetup | undefined;

export const piSetup = (): PiSetup => {
  if (!shared) {
    shared = reactive<PiSetup>(read()) as PiSetup;
    // 几个页面共用，不能随第一个用到它的页面一起停掉
    effectScope(true).run(() =>
      watch(
        shared!,
        () => {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(shared));
          } catch {
            // 忽略存储错误
          }
        },
        { deep: true },
      ),
    );
  }
  return shared;
};
