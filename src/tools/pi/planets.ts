/**
 * 行星类型与可采集的 P0 资源。
 *
 * 来源：EVE University Wiki「Planets」，每种行星 5 种资源（SDE 的 planetSchematics 里没有这层映射，
 * 所以是手工录入的表）。测试里用 SDE 配方交叉检查：15 种 P0 都出现且每个 P1 都能在某种行星上采到，
 * 并验证 Wiki 的论断“每种行星恰好有一个只靠本星球原料就能做出的 P3”。
 */
import { HIGH_TECH_PINS, rawMaterials, type PiGraph, type Tier } from './graph';

export type PlanetKey =
  | 'barren'
  | 'gas'
  | 'ice'
  | 'lava'
  | 'oceanic'
  | 'plasma'
  | 'storm'
  | 'temperate';

/** SDE 里的行星 typeID（mapPlanets 实际出现的 11/12/13/2014–2017/2063，以及新版同类的变体 id） */
export const PLANET_TYPE_IDS: Record<PlanetKey, number[]> = {
  temperate: [11, 56023],
  ice: [12, 56019],
  gas: [13],
  oceanic: [2014, 56021],
  lava: [2015, 56020],
  barren: [2016, 56018],
  storm: [2017, 56024],
  plasma: [2063, 56022],
};

export const PLANET_KEYS = Object.keys(PLANET_TYPE_IDS) as PlanetKey[];

/** 破碎行星（30889）与烧焦的贫瘠行星（73911）不能殖民（Wiki：九种行星里只有八种支持殖民） */
export const NON_COLONIZABLE_TYPE_IDS = [30889, 73911];

/** 行星 typeID → 类型；不能殖民或未知返回 undefined */
export const planetKeyOfTypeID = (typeID: number): PlanetKey | undefined =>
  PLANET_KEYS.find((key) => PLANET_TYPE_IDS[key].includes(typeID));

/** 每种行星的代表 typeID（用于显示图标 / 名称） */
export const planetRepresentativeTypeID = (key: PlanetKey): number => PLANET_TYPE_IDS[key][0]!;

// P0 typeID（名称都在 SDE 里，页面用 TypeLabel 显示）
const P0 = {
  aqueous: 2268,
  baseMetals: 2267,
  nobleMetals: 2270,
  heavyMetals: 2272,
  planktic: 2286,
  complexOrganisms: 2287,
  carbon: 2288,
  autotrophs: 2305,
  nonCs: 2306,
  felsic: 2307,
  suspendedPlasma: 2308,
  ionic: 2309,
  nobleGas: 2310,
  reactiveGas: 2311,
  microOrganisms: 2073,
};

export const PLANET_P0: Record<PlanetKey, number[]> = {
  barren: [P0.aqueous, P0.baseMetals, P0.carbon, P0.microOrganisms, P0.nobleMetals],
  gas: [P0.aqueous, P0.baseMetals, P0.ionic, P0.nobleGas, P0.reactiveGas],
  ice: [P0.aqueous, P0.heavyMetals, P0.microOrganisms, P0.nobleGas, P0.planktic],
  lava: [P0.baseMetals, P0.felsic, P0.heavyMetals, P0.nonCs, P0.suspendedPlasma],
  oceanic: [P0.aqueous, P0.carbon, P0.complexOrganisms, P0.microOrganisms, P0.planktic],
  plasma: [P0.baseMetals, P0.heavyMetals, P0.nobleMetals, P0.nonCs, P0.suspendedPlasma],
  storm: [P0.aqueous, P0.baseMetals, P0.ionic, P0.nobleGas, P0.suspendedPlasma],
  temperate: [P0.aqueous, P0.autotrophs, P0.carbon, P0.complexOrganisms, P0.microOrganisms],
};

/** 高科技工厂只能建在贫瘠和温和行星上（Wiki「Planetary buildings」；SDE 里高科技工厂 pin 的 planetRestriction 也只有这两种） */
export const HIGH_TECH_PLANETS: PlanetKey[] = ['barren', 'temperate'];

/** 展开一个物品要用到的全部 P0（沿配方向下，所有层级）。P0 自身返回自己 */
export function rawInputsOf(graph: PiGraph, typeID: number): Set<number> {
  const result = new Set<number>();
  const seen = new Set<number>();
  const walk = (id: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    const schematic = graph.byOutput.get(id);
    if (!schematic) {
      result.add(id);
      return;
    }
    for (const input of schematic.inputs) walk(input.typeID);
  };
  walk(typeID);
  return result;
}

/** 配方链里是否含高科技工厂（P4）：整条链只要有 P4 节点就需要贫瘠 / 温和行星 */
export const needsHighTech = (graph: PiGraph, typeID: number): boolean => {
  const schematic = graph.byOutput.get(typeID);
  if (!schematic) return false;
  return schematic.pins.some((pin) => HIGH_TECH_PINS.includes(pin));
};

export interface PlanetCover {
  /** 选中的行星类型 */
  planets: PlanetKey[];
  /** 链里用到的 P0 是否全部被覆盖 */
  complete: true;
}

/**
 * 能覆盖 `needed` 里全部 P0 的最小行星类型组合（8 种里挑，枚举 256 个子集）。
 * `requireOneOf` 非空时组合里至少要有其中一种（P4 的高科技工厂只能建在贫瘠 / 温和）。
 * 返回所有最小大小的组合，按行星类型固定顺序排列；没有可行组合返回空数组。
 * `available` 限定可选的行星类型（星球导向时只有手里有的类型）。
 */
export function minimalPlanetCovers(
  needed: ReadonlySet<number>,
  options: { available?: readonly PlanetKey[]; requireOneOf?: readonly PlanetKey[] } = {},
): PlanetKey[][] {
  const pool = (options.available ?? PLANET_KEYS).filter((key) => PLANET_KEYS.includes(key));
  const require = options.requireOneOf && options.requireOneOf.length > 0 ? options.requireOneOf : undefined;
  const best: PlanetKey[][] = [];
  let bestSize = Infinity;
  for (let mask = 0; mask < 1 << pool.length; mask++) {
    const picked = pool.filter((_, index) => mask & (1 << index));
    if (picked.length > bestSize) continue;
    if (require && !picked.some((key) => require.includes(key))) continue;
    const covered = new Set(picked.flatMap((key) => PLANET_P0[key]));
    if (![...needed].every((id) => covered.has(id))) continue;
    if (picked.length < bestSize) {
      bestSize = picked.length;
      best.length = 0;
    }
    best.push(picked);
  }
  return best;
}

export interface Producible {
  typeID: number;
  tier: Tier;
  /** 只靠这些行星类型的 P0，整条链能不能做出来 */
  possible: boolean;
  /** 一颗行星就能把整条链的 P0 都采齐（P4 还要求这颗行星能建高科技工厂） */
  singlePlanet: PlanetKey[];
  /** 做它至少要几种行星类型（在你手里的类型里挑）；做不出来为 undefined */
  minPlanets: number | undefined;
}

/**
 * 给定手里有的行星类型，算每个配方产物能不能产。
 * 只考虑“原料能否采到”：不考虑殖民地数量上限、CPU / 电力、运输。
 */
export function producibleFrom(graph: PiGraph, owned: readonly PlanetKey[]): Producible[] {
  const out: Producible[] = [];
  for (const schematic of graph.schematics) {
    const typeID = schematic.output.typeID;
    const tier = graph.tier.get(typeID) ?? 1;
    const needed = rawInputsOf(graph, typeID);
    const high = needsHighTech(graph, typeID) ? HIGH_TECH_PLANETS : undefined;
    const covers = minimalPlanetCovers(needed, { available: owned, requireOneOf: high });
    const single = owned.filter(
      (key) =>
        [...needed].every((id) => PLANET_P0[key].includes(id)) && (!high || high.includes(key)),
    );
    out.push({
      typeID,
      tier,
      possible: covers.length > 0,
      singlePlanet: single,
      minPlanets: covers[0]?.length,
    });
  }
  return out.sort((a, b) => a.tier - b.tier || a.typeID - b.typeID);
}

/** 所有 P0 是否都能在某种行星上采到（自检用） */
export const allRawCovered = (graph: PiGraph): boolean =>
  rawMaterials(graph).every((id) => PLANET_KEYS.some((key) => PLANET_P0[key].includes(id)));
