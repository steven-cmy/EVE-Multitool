import type {
  HullArea,
  ModelStage,
  SkinLook,
  TurretMount,
} from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

export const STAGE_FILES: { scene: string; ship: string };
export function turretFile(file?: string): string | undefined;
export function turretMaterials(faction: Source, look?: SkinLook): (string | undefined)[];
export function turretArea(
  tree: Source,
  areas: number,
  options: { faction?: Source; look?: SkinLook; materials?: Record<string, Source | undefined> },
): HullArea;
export function stageOf(scene: Source, ship: Source): ModelStage;
export function mountsOf(hull: Source): TurretMount[];
