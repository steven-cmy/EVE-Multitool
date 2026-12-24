import {
  getCompressedTypeMap,
  getGroup,
  getType,
  getTypeDogma,
  getTypeMaterials,
  listGroupsByCategory,
  listTypeIdsByGroup,
  type SdeGroup,
  type SdeType,
} from '@/core/sde';
import { loadSdeLists } from '@/core/sde/lists';
import {
  ASTEROID_CATEGORY_ID,
  isBatchCompressedName,
  kindOfAsteroidGroup,
  type ReprocessKind,
} from './catalog';
import { SCRAPMETAL_SKILL_ID, reprocessingSkillOf, type TypeMaterial } from './yield';

/** 一个可精炼的物品：材料、每份个数、体积、对应的精炼技能和是否压缩 */
export interface ReprocessItem {
  typeID: number;
  type: SdeType;
  kind: ReprocessKind;
  compressed: boolean;
  portionSize: number;
  volume: number;
  materials: TypeMaterial[];
  /** 具体精炼技能 typeID（矿石/冰/月矿）；残骸为 Scrapmetal Processing */
  skillID: number | undefined;
}

/** 可选的矿石分组：小行星分类里已发布的分组 */
export async function listOreGroups(): Promise<(SdeGroup & { kind: 'ore' | 'ice' | 'moon' })[]> {
  // 先读清单索引：矿石 / 冰 / 月矿的分类以 SDE 为准（新增月矿组自动归对）
  const [groups] = await Promise.all([listGroupsByCategory(ASTEROID_CATEGORY_ID), loadSdeLists()]);
  return groups
    .filter((group) => group.published)
    .map((group) => ({ ...group, kind: kindOfAsteroidGroup(group.groupID) }));
}

/** 读取一个物品的精炼信息；没有材料（不可精炼）或已淘汰的批量压缩矿返回 undefined */
export async function loadReprocessItem(
  typeID: number,
  compressedIds?: ReadonlySet<number>,
): Promise<ReprocessItem | undefined> {
  const [type, record, dogma] = await Promise.all([
    getType(typeID),
    getTypeMaterials(typeID),
    getTypeDogma(typeID),
  ]);
  if (!type || !record || record.materials.length === 0) return undefined;
  await loadSdeLists();
  if (isBatchCompressedName(type.name.en)) return undefined;

  const group = await getGroup(type.groupID);
  const skill = reprocessingSkillOf(dogma?.dogmaAttributes);
  let kind: ReprocessKind;
  if (group?.categoryID === ASTEROID_CATEGORY_ID) kind = kindOfAsteroidGroup(type.groupID);
  else kind = skill === undefined ? 'scrap' : 'other';

  const compressed =
    compressedIds?.has(typeID) ??
    (kind !== 'scrap' && /^compressed /i.test(type.name.en ?? ''));

  return {
    typeID,
    type,
    kind,
    compressed,
    portionSize: type.portionSize && type.portionSize > 0 ? type.portionSize : 1,
    volume: type.volume ?? 0,
    materials: record.materials,
    skillID: kind === 'scrap' ? SCRAPMETAL_SKILL_ID : skill,
  };
}

/** 一个分组下所有已发布、可精炼的物品（过滤掉批量压缩矿） */
export async function loadGroupItems(groupID: number): Promise<ReprocessItem[]> {
  const [ids, compressedMap] = await Promise.all([
    listTypeIdsByGroup(groupID, false),
    getCompressedTypeMap().catch(() => new Map<number, number>()),
  ]);
  // 压缩矿的 typeID 是 compressibleTypes 的值
  const compressedIds = new Set(compressedMap.values());
  const items = await Promise.all(ids.map((id) => loadReprocessItem(id, compressedIds)));
  return items.filter(
    (item): item is ReprocessItem => item !== undefined && item.type.published === true,
  );
}
