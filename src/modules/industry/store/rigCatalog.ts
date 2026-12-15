import { getStructureRigSlots } from '@/core/industry';
import { loadManufacturingRigIndex, type SdeRigEntry } from '@/core/sde';
import { STRUCTURE_TYPE_IDS, type StructureKind } from '@/modules/industry/domain/constants';
import {
  STRUCTURE_RIG_SIZE_FALLBACK,
  type ManufacturingRigBonus,
} from '@/modules/industry/domain/rigs';

export interface RigCatalogEntry extends ManufacturingRigBonus {
  name: SdeRigEntry['name'];
  /** 改装件尺寸（1547）：2 M / 3 L / 4 XL */
  size: number;
  calibration: number;
}

let catalog: Promise<Map<number, RigCatalogEntry>> | undefined;

/** 全部制造改装件（public/sde/rigs.json，构建时生成）；整表只读一次，不再逐个请求 SDE 记录 */
export const loadManufacturingRigCatalog = (): Promise<Map<number, RigCatalogEntry>> => {
  catalog ??= loadManufacturingRigIndex()
    .then(
      (index) =>
        new Map(
          [...index.values()].map((rig) => [
            rig.typeID,
            {
              typeID: rig.typeID,
              groupID: rig.groupID,
              name: rig.name,
              materialPercent: rig.materialPercent,
              timePercent: rig.timePercent,
              costPercent: rig.costPercent,
              hiSec: rig.hiSec,
              lowSec: rig.lowSec,
              nullSec: rig.nullSec,
              size: rig.size,
              calibration: rig.calibration,
            },
          ]),
        ),
    )
    .catch((error) => {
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
