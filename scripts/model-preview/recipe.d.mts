import type { SkinLook } from '../../src/modules/items/ui/preview/modelApi';
import type {
  ModelRecipe,
  SurfaceMaterial,
  Vec3,
} from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

export function visibleGroups(faction: Source): Set<string>;
export function areaMaterials(
  faction: Source,
  area: Source,
  look?: SkinLook,
): (string | undefined)[];
/** 三级战略巡洋舰四个子系统的配方接成一份 */
export function mergeHulls(hulls: Source[]): {
  hull: Source & Record<string, Source[]> & { geometryResFilePath: string };
  offsets: Vec3[];
};
export function defaultParts(hull: Source): number[];
export function materialValues(material?: Source): SurfaceMaterial;
export function materialNames(hull: Source, faction: Source, look?: SkinLook): string[];
export function variantPath(file: string, folder?: string): string;
/** geometry 是模型文件的路径，服务器读完模型后换成它的说明；特效由服务器另外加上 */
export function buildRecipe(
  hull: Source,
  faction: Source,
  materials: Record<string, Source>,
  scene: { race?: Source; sky: string; generic: Source; look?: SkinLook; pattern?: Source },
): Omit<ModelRecipe, 'geometry' | 'effects'> & { geometry: string };
