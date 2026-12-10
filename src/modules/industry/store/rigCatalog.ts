import { getRigBonuses, getRigFitInfo, getStructureRigSlots } from '@/core/industry';
import { getType, listTypeIdsByGroup, type SdeType } from '@/core/sde';
import { STRUCTURE_TYPE_IDS, type StructureKind } from '@/modules/industry/domain/constants';
import {
  MANUFACTURING_RIG_GROUP_IDS,
  STRUCTURE_RIG_SIZE_FALLBACK,
  type ManufacturingRigBonus,
} from '@/modules/industry/domain/rigs';

export interface RigCatalogEntry extends ManufacturingRigBonus {
  name: SdeType['name'];
  /** 改装件尺寸（1547）：2 M / 3 L / 4 XL */
  size: number;
  calibration: number;
}

let catalog: Promise<Map<number, RigCatalogEntry>> | undefined;

/** 全部制造改装件（SDE 按组列出，不写死 typeID）；整表只读一次 */
export const loadManufacturingRigCatalog = (): Promise<Map<number, RigCatalogEntry>> => {
  catalog ??= (async () => {
    const ids = (
      await Promise.all(MANUFACTURING_RIG_GROUP_IDS.map((groupID) => listTypeIdsByGroup(groupID, false).catch(() => [])))
    ).flat();
    const entries = await Promise.all(
      ids.map(async (typeID) => {
        const [type, bonus, fit] = await Promise.all([
          getType(typeID),
          getRigBonuses(typeID).catch(() => undefined),
          getRigFitInfo(typeID).catch(() => undefined),
        ]);
        if (!type || !bonus || !fit) return undefined;
        return [typeID, { typeID, groupID: type.groupID, name: type.name, ...bonus, size: fit.size, calibration: fit.calibration }] as const;
      }),
    );
    return new Map(entries.flatMap((entry) => (entry ? [entry] : [])));
  })().catch((error) => {
    catalog = undefined;
    throw error;
  });
  return catalog;
};

/** 该建筑能装的改装件尺寸 */
export const structureRigSize = async (kind: StructureKind): Promise<number> => {
  const typeID = STRUCTURE_TYPE_IDS[kind];
  if (!typeID) return 0;
  const slots = await getStructureRigSlots(typeID).catch(() => undefined);
  return slots?.size ?? STRUCTURE_RIG_SIZE_FALLBACK[kind as 'raitaru'] ?? 0;
};
