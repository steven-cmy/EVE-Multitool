import {
  getCompressedTypeMap,
  getType,
  getTypeDogma,
  getTypeList,
  listTypeIdsByGroup,
  type Localized,
} from '@/core/sde';
import { listTypeIdsByAttributes, listTypeIdsByModifier, mergeIds } from '@/core/sde/lists';
import { loadGroupItems, type ReprocessItem } from '../../reprocess/domain/data';
import {
  CRYSTAL_GROUP_IDS,
  DEFAULT_SKILL_BONUS,
  DESTROYER_YIELD_ATTRIBUTE,
  DESTROYER_YIELD_SHIPS,
  MINER_GROUP_IDS,
  MINING_IMPLANT_IDS,
  MINING_SHIP_ATTRIBUTES,
  MINING_SHIP_IDS,
  RESOURCE_IMPLANT_GROUP_ID,
  SKILL,
  UPGRADE_GROUP_ID,
  attributeOf,
  ATTR,
  parseCrystal,
  parseImplant,
  parseMiner,
  parseShip,
  parseUpgrade,
  type MiningCrystal,
  type MiningImplant,
  type MiningModule,
  type MiningShip,
  type MiningUpgrade,
  type SkillBonusPerLevel,
} from './catalog';
import { compressionUnitsPerRaw } from './engine';

export interface Named<T> {
  value: T;
  name: Localized;
}

export interface MiningCatalog {
  modules: Named<MiningModule>[];
  crystals: Named<MiningCrystal>[];
  upgrades: Named<MiningUpgrade>[];
  implants: Named<MiningImplant>[];
  ships: Named<MiningShip>[];
  /** 技能每级的加成（读不到时用默认） */
  skillBonus: SkillBonusPerLevel;
}

const present = <T>(value: T | undefined): value is T => value !== undefined;

const read = async <T>(
  typeID: number,
  build: (
    type: NonNullable<Awaited<ReturnType<typeof getType>>>,
    dogma: Awaited<ReturnType<typeof getTypeDogma>>,
  ) => T | undefined,
): Promise<Named<T> | undefined> => {
  const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
  if (!type) return undefined;
  const value = build(type, dogma);
  return value === undefined ? undefined : { value, name: type.name };
};

/** 挖矿晶体（七十多个，请求量大，页面里单独在后台读取） */
export async function loadCrystals(): Promise<Named<MiningCrystal>[]> {
  const ids = (await Promise.all(CRYSTAL_GROUP_IDS.map((id) => listTypeIdsByGroup(id, false)))).flat();
  const crystals = await Promise.all(
    ids.map((id) => read(id, (type, dogma) => parseCrystal(id, type.groupID, dogma))),
  );
  return crystals.filter(present).sort((a, b) => a.value.typeID - b.value.typeID);
}

/** 读取矿机、增幅器、植入体和舰船（`crystals: false` 时不读晶体）；SDE 里读不到的条目直接跳过 */
export async function loadMiningCatalog(options: { crystals?: boolean } = {}): Promise<MiningCatalog> {
  const [minerIds, upgradeIds, implantGroupIds, shipsFromSde, yieldDestroyersFromSde] = await Promise.all([
    Promise.all(MINER_GROUP_IDS.map((id) => listTypeIdsByGroup(id, false))),
    listTypeIdsByGroup(UPGRADE_GROUP_ID, false),
    listTypeIdsByGroup(RESOURCE_IMPLANT_GROUP_ID, false),
    listTypeIdsByAttributes(MINING_SHIP_ATTRIBUTES),
    listTypeIdsByModifier(DESTROYER_YIELD_ATTRIBUTE, ATTR.amount),
  ]);
  // 以 SDE 为准：舰船按加成属性筛选、植入体按组 + 属性筛选；写死清单只作后备（SDE 里读不到的条目会被跳过）
  const shipIds = mergeIds(MINING_SHIP_IDS, shipsFromSde);
  const implantIds = mergeIds(MINING_IMPLANT_IDS, implantGroupIds);
  const yieldDestroyers = mergeIds(DESTROYER_YIELD_SHIPS, yieldDestroyersFromSde);

  const [modules, crystals, upgrades, implants, ships, skillBonus] = await Promise.all([
    Promise.all(minerIds.flat().map((id) => read(id, (_type, dogma) => parseMiner(id, dogma)))),
    options.crystals === false ? Promise.resolve([]) : loadCrystals(),
    Promise.all(upgradeIds.map((id) => read(id, (_type, dogma) => parseUpgrade(id, dogma)))),
    Promise.all(implantIds.map((id) => read(id, (_type, dogma) => parseImplant(id, dogma)))),
    Promise.all(
      shipIds.map((id) =>
        read(id, (type, dogma) => (dogma ? parseShip(id, type.groupID, dogma, yieldDestroyers) : undefined)),
      ),
    ),
    loadSkillBonus(),
  ]);

  const kindOrder = (kind: 'ore' | 'ice') => (kind === 'ore' ? 0 : 1);
  return {
    modules: modules
      .filter(present)
      .sort(
        (a, b) =>
          kindOrder(a.value.kind) - kindOrder(b.value.kind) ||
          a.value.amount / a.value.durationMs - b.value.amount / b.value.durationMs ||
          a.value.typeID - b.value.typeID,
      ),
    crystals,
    upgrades: upgrades
      .filter(present)
      .sort((a, b) => Math.abs(a.value.percent) - Math.abs(b.value.percent) || a.value.typeID - b.value.typeID),
    implants: implants.filter(present).sort((a, b) => a.value.typeID - b.value.typeID),
    ships: ships.filter(present),
    skillBonus,
  };
}

/** 技能每级加成：Mining / Astrogeology 的产量加成（434），Ice Harvesting 的周期加成（780） */
async function loadSkillBonus(): Promise<SkillBonusPerLevel> {
  const [mining, astro, ice] = await Promise.all([
    getTypeDogma(SKILL.mining),
    getTypeDogma(SKILL.astrogeology),
    getTypeDogma(SKILL.iceHarvesting),
  ]).catch(() => [undefined, undefined, undefined] as const);
  return {
    mining: attributeOf(mining, ATTR.yieldBonus) ?? DEFAULT_SKILL_BONUS.mining,
    astrogeology: attributeOf(astro, ATTR.yieldBonus) ?? DEFAULT_SKILL_BONUS.astrogeology,
    iceHarvesting: attributeOf(ice, ATTR.iceDurationBonus) ?? DEFAULT_SKILL_BONUS.iceHarvesting,
  };
}

export interface OreSet {
  typeIDs: Set<number>;
  groupIDs: Set<number>;
}

/** 晶体声明的“生效矿石”列表；读不到返回 undefined（按不匹配处理） */
export async function loadOreSet(typeListID: number | undefined): Promise<OreSet | undefined> {
  if (typeListID === undefined) return undefined;
  const list = await getTypeList(typeListID).catch(() => undefined);
  if (!list) return undefined;
  return {
    typeIDs: new Set(list.includedTypeIDs ?? []),
    groupIDs: new Set(list.includedGroupIDs ?? []),
  };
}

/** 一种矿石一行：原矿、对应的压缩矿和压缩比 */
export interface OreRow {
  raw: ReprocessItem;
  compressed: ReprocessItem | undefined;
  /** 每个原矿压缩出几个压缩矿（SDE 里两者每份个数与产出相同，所以是 1） */
  compressedPerRaw: number;
}

/** 一个矿石组下的所有原矿（压缩矿并入对应原矿的那一行），按名字排序留给界面 */
export async function loadOreRows(groupID: number): Promise<OreRow[]> {
  const [items, compressedMap] = await Promise.all([
    loadGroupItems(groupID),
    getCompressedTypeMap().catch(() => new Map<number, number>()),
  ]);
  const byId = new Map(items.map((item) => [item.typeID, item]));
  return items
    .filter((item) => !item.compressed)
    .map((raw) => {
      const compressedId = compressedMap.get(raw.typeID);
      const compressed = compressedId === undefined ? undefined : byId.get(compressedId);
      return {
        raw,
        compressed,
        compressedPerRaw: (compressed && compressionUnitsPerRaw(raw, compressed)) ?? 1,
      };
    });
}
