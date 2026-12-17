/**
 * 战斗判定用到的两份"环境知识"：哪些虫洞星系可以驻地、哪些船型是建筑。
 * 判定函数本身是同步的，数据由加载器（topologyLoader.ts）在查询前填好；
 * 测试里直接传自己的 `BattleEnv`，不碰这里的全局表。
 */

export const WORMHOLE_ID_MIN = 31_000_000;
export const WORMHOLE_ID_MAX = 31_999_999;

/** 席拉、破碎洞（C13 小破碎洞和 C1–C6 大破碎洞）和漂流者洞所在的星域，取不到 SDE 记录时的退路 */
export const NON_RESIDENTIAL_REGION_IDS: ReadonlySet<number> = new Set([
  11_000_031, 11_000_032, 11_000_033,
]);

/** 建筑 Structure 与 Starbase 的物品分类 */
export const STRUCTURE_CATEGORY_IDS = [65, 23] as const;

/** 没有人开船的物品分类：建筑、星堡、部署物、轨道设施；打它们的击杀不计入「回来的人」 */
export const NON_PILOT_CATEGORY_IDS = [65, 23, 22, 46] as const;

export const isWormholeSystemID = (id: number): boolean =>
  id >= WORMHOLE_ID_MIN && id <= WORMHOLE_ID_MAX;

/** 势力战争民兵军团：虽然是 NPC 军团，但里面是真人，照常当一方。取不到后端数据时用这份 */
export const MILITIA_CORPORATION_IDS: ReadonlySet<number> = new Set([
  1_000_179, 1_000_180, 1_000_181, 1_000_182, 1_000_436, 1_000_437,
]);

/** 后端 `/v1/kills/fw` 里用到的部分 */
export interface FactionWarfareData {
  /** 有向敌对对子 [势力, 敌对势力] */
  wars: number[][];
  militia: Record<string, number>;
}

export interface BattleEnv {
  /** 两个势力是不是正在敌对；没给就是不启用势力规则 */
  hostileFactions?: (a: number, b: number) => boolean;
  /** 是虫洞，并且这里允许锚定建筑（有人常住） */
  isResidentialWormhole(systemID: number): boolean;
  /** 建筑、星堡的船型 ID */
  structureTypeIDs: ReadonlySet<number>;
  /** 没有人开船的船型 ID（分类见 NON_PILOT_CATEGORY_IDS） */
  nonPilotTypeIDs?: ReadonlySet<number>;
}

/** 星系记录里和驻地判断有关的几项（SDE mapSolarSystems 的子集） */
export interface SolarSystemInfo {
  regionID?: number;
  name?: string | { en?: string } | Record<string, string | undefined>;
  disallowedAnchorCategories?: number[];
}

const nameOf = (info: SolarSystemInfo): string | undefined => {
  const name = info.name;
  if (!name) return undefined;
  if (typeof name === 'string') return name;
  return name.en ?? Object.values(name).find((value) => typeof value === 'string');
};

/** 记录里没有 `disallowedAnchorCategories` 时的退路：按星域和名字排除 */
export const residentialFallback = (id: number, info?: SolarSystemInfo): boolean => {
  if (!isWormholeSystemID(id)) return false;
  if (info?.regionID !== undefined && NON_RESIDENTIAL_REGION_IDS.has(info.regionID)) return false;
  const name = info ? nameOf(info) : undefined;
  if (name?.startsWith('J0')) return false;
  return true;
};

/** 从 SDE 记录判断；记录里有 `disallowedAnchorCategories` 且含 65 就不能驻地 */
export const residentialFromRecord = (id: number, record?: SolarSystemInfo): boolean => {
  if (!isWormholeSystemID(id)) return false;
  if (record?.disallowedAnchorCategories?.includes(65)) return false;
  return true;
};

/**
 * `getRecord` 取 SDE 的星系记录；取不到（抛错或没有记录）时用 `getFallback` 给的星域和名字退回。
 * 非虫洞直接返回 false，不取记录。
 */
export async function isResidentialWormhole(
  systemID: number,
  getRecord: (id: number) => Promise<SolarSystemInfo | undefined>,
  getFallback?: (id: number) => Promise<SolarSystemInfo | undefined>,
): Promise<boolean> {
  if (!isWormholeSystemID(systemID)) return false;
  let record: SolarSystemInfo | undefined;
  try {
    record = await getRecord(systemID);
  } catch {
    record = undefined;
  }
  if (record) return residentialFromRecord(systemID, record);
  let fallback: SolarSystemInfo | undefined;
  try {
    fallback = await getFallback?.(systemID);
  } catch {
    fallback = undefined;
  }
  return residentialFallback(systemID, fallback);
}

const residentialCache = new Map<number, boolean>();
let structureTypes: ReadonlySet<number> = new Set();
let nonPilotTypes: ReadonlySet<number> = new Set();
let militia = MILITIA_CORPORATION_IDS;
const noHostility = () => false;
let hostility: (a: number, b: number) => boolean = noHostility;

/** 全局环境：加载器填表；没填过的虫洞按"可驻地"处理，没填建筑船型则没有建筑 */
export const battleEnv: BattleEnv & {
  setResidential(systemID: number, value: boolean): void;
  setStructureTypes(ids: ReadonlySet<number>): void;
  setNonPilotTypes(ids: ReadonlySet<number>): void;
  hasResidential(systemID: number): boolean;
  /** 民兵军团 */
  readonly militiaCorporationIDs: ReadonlySet<number>;
  setFactionWarfare(data: FactionWarfareData | undefined): void;
} = {
  get hostileFactions() {
    return hostility;
  },
  get militiaCorporationIDs() {
    return militia;
  },
  setFactionWarfare: (data) => {
    const ids = Object.values(data?.militia ?? {});
    militia = ids.length ? new Set(ids) : MILITIA_CORPORATION_IDS;
    if (!data?.wars.length) {
      hostility = noHostility;
      return;
    }
    const pairs = new Set(data.wars.map(([a, b]) => `${a}>${b}`));
    hostility = (a, b) => pairs.has(`${a}>${b}`) || pairs.has(`${b}>${a}`);
  },
  isResidentialWormhole: (systemID) => {
    if (!isWormholeSystemID(systemID)) return false;
    return residentialCache.get(systemID) ?? true;
  },
  get structureTypeIDs() {
    return structureTypes;
  },
  setResidential: (systemID, value) => {
    residentialCache.set(systemID, value);
  },
  setStructureTypes: (ids) => {
    structureTypes = ids;
  },
  get nonPilotTypeIDs() {
    return nonPilotTypes;
  },
  setNonPilotTypes: (ids) => {
    nonPilotTypes = ids;
  },
  hasResidential: (systemID) => residentialCache.has(systemID),
};
