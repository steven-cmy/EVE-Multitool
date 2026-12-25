import { getStructureRigSlots } from '@/core/industry';
import type { SdeType } from '@/core/sde';
import { STRUCTURE_TYPE_IDS, type StructureKind } from '@/modules/industry/domain/constants';
import { STRUCTURE_RIG_SIZE_FALLBACK, type ManufacturingRigBonus } from '@/modules/industry/domain/rigs';

export interface RigCatalogEntry extends ManufacturingRigBonus {
  name: SdeType['name'];
  /** 改装件尺寸（1547）：2 M / 3 L / 4 XL */
  size: number;
  calibration: number;
}

/** public/sde/rigs.json 的结构，由 `npm run sde:index` 在构建时从 SDE 的 dogma 属性生成 */
interface RigsFile {
  release: string;
  generatedAt: string;
  rigs: RigCatalogEntry[];
  /** 研究、复制、发明的改装件；旧索引里没有 */
  labRigs?: RigCatalogEntry[];
}

interface RigCatalogs {
  manufacturing: Map<number, RigCatalogEntry>;
  lab: Map<number, RigCatalogEntry>;
}
let catalog: Promise<RigCatalogs> | undefined;

/**
 * 全部工程改装件，整表只读 public/sde/rigs.json 一次（不再逐个物品请求 SDE）。
 * 文件缺失时直接报错，提示重新生成索引；失败不缓存，下次再试。
 */
const loadCatalogs = (): Promise<RigCatalogs> => {
  catalog ??= (async () => {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const response = await fetch(`${import.meta.env.BASE_URL}sde/rigs.json`).catch(() => undefined);
    const looksJson = response?.ok && !(response.headers.get('content-type') ?? '').includes('text/html');
    const file = looksJson ? ((await response!.json().catch(() => undefined)) as RigsFile | undefined) : undefined;
    if (!file || !Array.isArray(file.rigs)) {
      throw new Error('SDE rig catalog (rigs.json) is missing, run npm run sde:index');
    }
    const byId = (rigs: RigCatalogEntry[]) => new Map(rigs.map((rig) => [rig.typeID, rig] as const));
    return { manufacturing: byId(file.rigs), lab: byId(file.labRigs ?? []) };
  })().catch((error) => {
    catalog = undefined;
    throw error;
  });
  return catalog;
};
export const loadManufacturingRigCatalog = async () => (await loadCatalogs()).manufacturing;
export const loadLabRigCatalog = async () => (await loadCatalogs()).lab;

/** 该建筑能装的改装件尺寸 */
export const structureRigSize = async (kind: StructureKind): Promise<number> => {
  const typeID = STRUCTURE_TYPE_IDS[kind];
  if (!typeID) return 0;
  const slots = await getStructureRigSlots(typeID).catch(() => undefined);
  return slots?.size ?? STRUCTURE_RIG_SIZE_FALLBACK[kind as 'raitaru'] ?? 0;
};
