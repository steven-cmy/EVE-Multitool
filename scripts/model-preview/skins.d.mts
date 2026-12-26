import type { ModelSkin } from '../../src/modules/items/ui/preview/modelApi';

export interface SkinLook {
  faction?: string;
  materials: (string | undefined)[];
  pattern?: string;
  patternMaterials: (string | undefined)[];
  folder?: string;
}

export function buildSkins(
  tables: Record<
    'skins' | 'skinLicenses' | 'skinMaterials' | 'graphicMaterialSets',
    Record<string, unknown>[]
  >,
  ships: Iterable<number>,
): {
  skins: Map<number, ModelSkin & { ships: number[]; look: SkinLook }>;
  licenses: Record<number, { ships: number[]; skin: number }>;
};
