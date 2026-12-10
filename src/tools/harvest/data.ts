import {
  getType,
  getTypeDogma,
  listTypeIdsByGroup,
  type Localized,
} from '@/core/sde';
import { listTypeIdsByAttributes, mergeIds } from '@/core/sde/lists';
import {
  GAS_IMPLANT_GROUP_ID,
  GAS_IMPLANT_IDS,
  GAS_SHIP_ATTRIBUTES,
  GAS_SHIP_IDS,
  HARVESTER_GROUP_ID,
  SCOOP_GROUP_ID,
  hasPlausibleGasBonus,
  implantDurationPercent,
  parseModule,
  parseShip,
  type HarvestShip,
} from './catalog';
import type { HarvestModule } from './engine';

export interface NamedModule {
  module: HarvestModule;
  name: Localized;
}

export interface NamedShip {
  ship: HarvestShip;
  name: Localized;
}

export interface NamedImplant {
  typeID: number;
  name: Localized;
  /** 周期加成（百分数，负数＝缩短） */
  durationPercent: number;
}

export interface HarvestCatalog {
  modules: NamedModule[];
  ships: NamedShip[];
  implants: NamedImplant[];
}

const present = <T>(value: T | undefined): value is T => value !== undefined;

/** 读取采集模块（Scoop、Harvester）、可用舰船和植入体；SDE 里读不到的条目直接跳过 */
export async function loadHarvestCatalog(): Promise<HarvestCatalog> {
  const [scoopIds, harvesterIds, shipsFromSde, implantGroupIds] = await Promise.all([
    listTypeIdsByGroup(SCOOP_GROUP_ID, false),
    listTypeIdsByGroup(HARVESTER_GROUP_ID, false),
    listTypeIdsByAttributes(GAS_SHIP_ATTRIBUTES),
    listTypeIdsByGroup(GAS_IMPLANT_GROUP_ID, false),
  ]);
  // 以 SDE 为准：舰船按加成属性筛选、植入体按组 + 周期加成筛选；写死清单只作后备（SDE 里读不到的条目会被跳过）
  const fallbackShips = new Set<number>(GAS_SHIP_IDS);
  const fallbackImplants = new Set<number>(GAS_IMPLANT_IDS);

  const modules = (
    await Promise.all(
      [
        ...scoopIds.map((id) => [id, SCOOP_GROUP_ID] as const),
        ...harvesterIds.map((id) => [id, HARVESTER_GROUP_ID] as const),
      ].map(async ([typeID, groupID]): Promise<NamedModule | undefined> => {
        const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
        const module = parseModule(typeID, groupID, dogma);
        if (!type || !module) return undefined;
        return { module, name: type.name };
      }),
    )
  ).filter(present);

  const ships = (
    await Promise.all(
      mergeIds(GAS_SHIP_IDS, shipsFromSde).map(async (typeID): Promise<NamedShip | undefined> => {
        const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
        if (!type || !dogma) return undefined;
        const ship = parseShip(typeID, dogma);
        // SDE 筛出来的新舰船要求有合理的采气加成；写死清单里的照旧保留
        if (!fallbackShips.has(typeID) && !hasPlausibleGasBonus(ship)) return undefined;
        return { ship, name: type.name };
      }),
    )
  ).filter(present);

  const implants = (
    await Promise.all(
      mergeIds(GAS_IMPLANT_IDS, implantGroupIds).map(async (typeID): Promise<NamedImplant | undefined> => {
        const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
        if (!type || !dogma) return undefined;
        const durationPercent = implantDurationPercent(dogma);
        // 同组还有精炼 / 采矿增幅器植入体，没有采气周期加成的不收
        if (!fallbackImplants.has(typeID) && durationPercent === 0) return undefined;
        return { typeID, name: type.name, durationPercent };
      }),
    )
  ).filter(present);

  // 模块按种类、再按档次排序；植入体从弱到强
  modules.sort(
    (a, b) =>
      Number(a.module.kind === 'harvester') - Number(b.module.kind === 'harvester') ||
      a.module.requiredLevel - b.module.requiredLevel ||
      a.module.typeID - b.module.typeID,
  );
  implants.sort((a, b) => b.durationPercent - a.durationPercent);

  return { modules, ships, implants };
}
