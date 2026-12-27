import type { HullArea, ModelRecipe } from '../../src/modules/items/ui/preview/modelApi';

type Axis = 'y' | 'z';
interface Body {
  data: Uint8Array;
  info: ModelRecipe['geometry'];
}

export const COMMON: { geometry: string; albedo: string; recipe: string };
export function missileFile(file?: string): string | undefined;
export function loadedIn(missile: string): { bone: string; nose: Axis } | undefined;
export function stand(body: Body, nose: Axis, scale?: { length: number; width: number }): Body;
export function plainArea(albedo: string): HullArea;
