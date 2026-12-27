import type { Localized } from '../../src/core/sde/types';
import type { ModelSky } from '../../src/modules/items/ui/preview/modelApi';

export const SKY_FOLDERS: string[];
export function skyNames(tables: {
  mapRegions: { nebulaID: number; name: Localized }[];
  graphics: { graphicID: number; graphicFile?: string }[];
}): Record<string, Localized[]>;
export function buildSkies(files: string[], names: Record<string, Localized[]>): ModelSky[];
