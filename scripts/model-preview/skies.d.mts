import type { ModelSky } from '../../src/modules/items/ui/preview/modelApi';

export function buildSkies(
  files: string[],
  tables: {
    mapRegions: { nebulaID: number; name: Record<string, string> }[];
    graphics: { graphicID: number; graphicFile?: string }[];
  },
): ModelSky[];
