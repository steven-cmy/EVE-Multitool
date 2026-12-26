import type {
  HullArea,
  HullLight,
  ModelEffects,
  ModelRecipe,
} from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;
interface Body {
  data: Uint8Array;
  info: ModelRecipe['geometry'];
}

export function missileFile(file?: string): string | undefined;
export function cylinder(length: number, radius: number): Body;
export function placeBody(body: Body, warhead: Source): Body;
export function missileTexture(warhead: Source): string;
export function missileArea(albedo: string): HullArea;
export function missileEffects(warhead: Source): { lights: HullLight[]; effects: ModelEffects };
