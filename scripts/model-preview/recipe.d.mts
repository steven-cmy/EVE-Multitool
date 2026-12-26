import type { ModelRecipe, SurfaceMaterial } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

export function visibleGroups(faction: Source): Set<string>;
export function areaMaterials(faction: Source, areaType?: number): (string | undefined)[];
export function materialValues(material?: Source): SurfaceMaterial;
export function materialNames(hull: Source, faction: Source): string[];
/** geometry 是模型文件的路径，服务器读完模型后换成它的说明 */
export function buildRecipe(
  hull: Source,
  faction: Source,
  materials: Record<string, Source>,
  scene: { race?: Source; nebula: string; logos: ModelRecipe['logos'] },
): Omit<ModelRecipe, 'geometry'> & { geometry: string };
