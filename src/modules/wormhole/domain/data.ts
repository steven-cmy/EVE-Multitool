import type { Localized } from '@/core/sde/types';
import type { SystemPlanetRow } from '@/core/sde/systemPlanets';
import { POCHVEN } from './classes';

/** 环境效应 */
export const EFFECT_KEYS = [
  'blackHole',
  'cataclysmic',
  'magnetar',
  'pulsar',
  'redGiant',
  'wolfRayet',
] as const;
export type EffectKey = (typeof EFFECT_KEYS)[number];

/** 名称取自 SDE 的专有名词；旧索引里没有时显示这里的英文原文 */
export const TERMS = {
  blackHole: 'Black Hole',
  cataclysmic: 'Cataclysmic Variable',
  magnetar: 'Magnetar',
  pulsar: 'Pulsar',
  redGiant: 'Red Giant',
  wolfRayet: 'Wolf-Rayet Star',
  drifter: 'Drifters',
  pochven: 'Pochven',
} as const satisfies Record<EffectKey | 'drifter' | 'pochven', string>;
export type TermKey = keyof typeof TERMS;

/** public/sde/wormholes.json，由 `npm run sde:index` 生成（scripts/wormholes.mjs） */
export interface WormholesFile {
  /** 名称因语言而异的星系 */
  names: Record<string, Localized>;
  /** 效应、流浪者、波赫文的官方名称 */
  terms?: Partial<Record<TermKey, Localized>>;
  /** [星系 ID, 英文名, 等级, 效应信标 typeID, 是否破碎, 星座 ID, 恒星 typeID] */
  systems: [number, string, number, number, number, number, number][];
  /** [星座 ID, 名称, 星域 ID] */
  constellations: [number, string, number][];
  regions: [number, string][];
  /** [代码, typeID, 目标等级, 寿命（分钟）, 总质量, 单次质量, 质量恢复] */
  types: [string, number, number, number, number, number, number][];
  /** 效应用到的属性：[attributeID, 各语言名称] */
  attributes: [number, Localized][];
  /** [信标 typeID, 效应, 效应等级, [attributeID, 值][]] */
  effects: [number, EffectKey, number, [number, number][]][];
}

/** data/community.json：SDE 没有的部分，来自 Tripwire（scripts/build-wormhole-statics.mjs） */
export interface CommunityFile {
  date: string;
  destinations: Record<string, string>;
  origins: Record<string, number[]>;
  /** 星系英文名 → 空格分隔的虫洞代码 */
  statics: Record<string, string>;
}

export interface WormholeType {
  code: string;
  typeID: number;
  /** 目标等级；K162 是出口一侧，没有固定去向，为 undefined */
  target?: number;
  /** 目标是某个具体星系时的星系名 */
  targetSystem?: string;
  minutes: number;
  mass: number;
  jump: number;
  regen: number;
  /** 会出现在哪些等级的空间；没有资料时为空 */
  origins: number[];
}

export interface WormholeEffect {
  typeID: number;
  key: EffectKey;
  level: number;
  values: [attributeID: number, value: number][];
}

export interface WormholeSystem {
  id: number;
  name: string;
  names?: Localized;
  classID: number;
  effect?: WormholeEffect;
  shattered: boolean;
  constellation: string;
  region: string;
  starTypeID: number;
  statics: WormholeType[];
  /** 行星 typeID → 数量 */
  planets: ReadonlyMap<number, number>;
}

export interface WormholeData {
  systems: WormholeSystem[];
  byName: ReadonlyMap<string, WormholeSystem>;
  types: WormholeType[];
  byCode: ReadonlyMap<string, WormholeType>;
  attributes: ReadonlyMap<number, Localized>;
  terms: Partial<Record<TermKey, Localized>>;
  /** 等级 → 游荡洞 */
  wandering: ReadonlyMap<number, WormholeType[]>;
  /** 固定洞资料的日期 */
  staticsDate: string;
}

const planetCounts = (row: SystemPlanetRow | undefined): Map<number, number> => {
  const counts = new Map<number, number>();
  for (let i = 1; row && i + 1 < row.length; i += 2) counts.set(row[i]!, row[i + 1]!);
  return counts;
};

export function buildWormholeData(
  file: WormholesFile,
  community: CommunityFile,
  planetRows: readonly SystemPlanetRow[],
): WormholeData {
  const types = file.types.map(
    ([code, typeID, target, minutes, mass, jump, regen]): WormholeType => ({
      code,
      typeID,
      // SDE 里 C729 的目标等级写成 -1，它通往波赫文
      target: target === -1 ? POCHVEN : target || undefined,
      targetSystem: community.destinations[code],
      minutes,
      mass,
      jump,
      regen,
      origins: [...(community.origins[code] ?? [])],
    }),
  );
  types.sort((a, b) => (a.code < b.code ? -1 : 1));
  const byCode = new Map(types.map((type) => [type.code, type]));
  const effects = new Map(
    file.effects.map(([typeID, key, level, values]) => [typeID, { typeID, key, level, values }]),
  );
  const constellations = new Map(file.constellations.map((row) => [row[0], row]));
  const regions = new Map(file.regions);
  const planets = new Map(planetRows.map((row) => [row[0]!, row]));

  const systems = file.systems.map(
    ([id, name, classID, beacon, shattered, constellationID, starTypeID]): WormholeSystem => {
      const constellation = constellations.get(constellationID);
      return {
        id,
        name,
        names: file.names[id],
        classID,
        effect: effects.get(beacon),
        shattered: shattered === 1,
        constellation: constellation?.[1] ?? '',
        region: regions.get(constellation?.[2] ?? 0) ?? '',
        starTypeID,
        statics: (community.statics[name] ?? '')
          .split(' ')
          .flatMap((code) => byCode.get(code) ?? []),
        planets: planetCounts(planets.get(id)),
      };
    },
  );

  // 社区资料没写到的来源：既然是某级星系的固定洞，就会出现在那一级
  for (const system of systems) {
    for (const type of system.statics) {
      if (!type.origins.includes(system.classID)) type.origins.push(system.classID);
    }
  }

  return {
    systems,
    byName: new Map(systems.map((system) => [system.name.toLowerCase(), system])),
    types,
    byCode,
    attributes: new Map(file.attributes),
    terms: file.terms ?? {},
    wandering: wanderingByClass(systems, types),
    staticsDate: community.date,
  };
}

/**
 * 各等级可能出现的游荡洞：资料里会出现在该等级、但不是该等级任何星系固定洞的代码。
 * 同级星系的固定洞不会游荡到别的星系，所以要排除。
 */
export function wanderingByClass(
  systems: readonly WormholeSystem[],
  types: readonly WormholeType[],
): Map<number, WormholeType[]> {
  const fixed = new Map<number, Set<string>>();
  for (const system of systems) {
    const codes = fixed.get(system.classID) ?? new Set();
    for (const type of system.statics) codes.add(type.code);
    fixed.set(system.classID, codes);
  }
  return new Map(
    [...fixed].map(([classID, codes]) => [
      classID,
      types
        .filter((type) => type.origins.includes(classID) && !codes.has(type.code))
        .sort((a, b) => (a.target ?? 99) - (b.target ?? 99) || (a.code < b.code ? -1 : 1)),
    ]),
  );
}

/** 按星系 ID 或英文名找星系 */
export const findSystem = (data: WormholeData, key: string): WormholeSystem | undefined =>
  data.byName.get(key.trim().toLowerCase()) ??
  data.systems.find((system) => String(system.id) === key.trim());
