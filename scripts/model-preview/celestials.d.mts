import type { BodyRecipe } from '../../src/modules/items/ui/preview/body/bodyApi';
import type { SimpleRecipe } from '../../src/modules/items/ui/preview/simple/SimpleModels';
import type { SdeGraphic } from '../../src/core/sde/types';
import type { Ball } from './balls.mjs';
import type { Flare } from './flares.mjs';

export function createCelestials(tools: {
  read: (name: string) => Promise<Uint8Array | undefined>;
  has: (name: string) => Promise<boolean>;
  size: (names: string[]) => Promise<number>;
}): {
  body: (graphicFile?: string, heightFiles?: (string | undefined)[]) => Promise<BodyRecipe>;
  flare: (graphicFile?: string) => Promise<Flare | undefined>;
  ball: (graphicFile?: string, patternFile?: string) => Promise<Ball>;
  simple: (
    graphic: SdeGraphic,
    roomy?: boolean,
  ) => Promise<{ json: SimpleRecipe; data: Uint8Array }>;
};
