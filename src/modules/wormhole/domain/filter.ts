import { EFFECT_KEYS, type EffectKey, type WormholeSystem } from './data';
import { STATIC_TARGETS, SYSTEM_CLASSES } from './classes';

export interface SystemFilter {
  /** 星系、星座、星域名或固定洞代码 */
  q: string;
  /** 空 = 不限 */
  classes: number[];
  /** 固定洞必须通往这些地方（全部满足） */
  targets: number[];
  effect?: EffectKey | 'none';
  /** 必须有这些类型的行星（全部满足） */
  planets: number[];
  shattered?: boolean;
}

/** 虫洞星系里出现的行星类型 */
export const PLANET_TYPES = [2016, 13, 12, 2015, 2014, 2063, 30889, 2017, 11] as const;

type Query = Record<string, unknown>;

const numbers = (value: unknown, allowed: readonly number[]): number[] => {
  const wanted = new Set(String(value ?? '').split(',').filter(Boolean).map(Number));
  return allowed.filter((id) => wanted.has(id));
};

/** 网址参数 → 筛选条件；认不出的值忽略 */
export const parseFilter = (query: Query): SystemFilter => ({
  q: typeof query.q === 'string' ? query.q : '',
  classes: numbers(query.class, SYSTEM_CLASSES),
  targets: numbers(query.to, STATIC_TARGETS),
  effect: [...EFFECT_KEYS, 'none' as const].find((key) => key === query.effect),
  planets: numbers(query.planets, PLANET_TYPES),
  shattered: query.shattered === '1' ? true : query.shattered === '0' ? false : undefined,
});

export const filterQuery = (filter: SystemFilter): Record<string, string> => {
  const query: Record<string, string> = {};
  if (filter.q.trim()) query.q = filter.q;
  if (filter.classes.length) query.class = filter.classes.join(',');
  if (filter.targets.length) query.to = filter.targets.join(',');
  if (filter.effect) query.effect = filter.effect;
  if (filter.planets.length) query.planets = filter.planets.join(',');
  if (filter.shattered !== undefined) query.shattered = filter.shattered ? '1' : '0';
  return query;
};

export function filterSystems(
  systems: readonly WormholeSystem[],
  filter: SystemFilter,
): WormholeSystem[] {
  const text = filter.q.normalize('NFKC').trim().toLowerCase();
  const matches = (system: WormholeSystem) =>
    system.name.toLowerCase().includes(text) ||
    system.constellation.toLowerCase().includes(text) ||
    system.region.toLowerCase().includes(text) ||
    system.statics.some((type) => type.code.toLowerCase() === text) ||
    Object.values(system.names ?? {}).some((name) => name.toLowerCase().includes(text));
  return systems.filter(
    (system) =>
      (!filter.classes.length || filter.classes.includes(system.classID)) &&
      filter.targets.every((target) => system.statics.some((type) => type.target === target)) &&
      (!filter.effect || (system.effect?.key ?? 'none') === filter.effect) &&
      filter.planets.every((id) => system.planets.has(id)) &&
      (filter.shattered === undefined || system.shattered === filter.shattered) &&
      (!text || matches(system)),
  );
}
