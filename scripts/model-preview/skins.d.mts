import type { ModelSkin } from '../../src/modules/items/ui/preview/modelApi';

export function buildSkins(
  tables: Record<
    'skins' | 'skinLicenses' | 'skinMaterials' | 'graphicMaterialSets',
    Record<string, unknown>[]
  >,
  ships: Iterable<number>,
): {
  skins: Map<number, ModelSkin & { ships: number[] }>;
  licenses: Record<number, { ships: number[]; skin: number }>;
};
