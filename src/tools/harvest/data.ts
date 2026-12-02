import {
  getType,
  getTypeDogma,
  listTypeIdsByGroup,
  type Localized,
} from '@/api/sde';
import {
  GAS_IMPLANT_IDS,
  GAS_SHIP_IDS,
  HARVESTER_GROUP_ID,
  SCOOP_GROUP_ID,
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
  const [scoopIds, harvesterIds] = await Promise.all([
    listTypeIdsByGroup(SCOOP_GROUP_ID, false),
    listTypeIdsByGroup(HARVESTER_GROUP_ID, false),
  ]);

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
      GAS_SHIP_IDS.map(async (typeID): Promise<NamedShip | undefined> => {
        const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
        if (!type || !dogma) return undefined;
        return { ship: parseShip(typeID, dogma), name: type.name };
      }),
    )
  ).filter(present);

  const implants = (
    await Promise.all(
      GAS_IMPLANT_IDS.map(async (typeID): Promise<NamedImplant | undefined> => {
        const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
        if (!type || !dogma) return undefined;
        return { typeID, name: type.name, durationPercent: implantDurationPercent(dogma) };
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
