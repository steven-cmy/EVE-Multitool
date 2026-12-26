import type { BodyLayer } from '../../src/modules/items/ui/preview/body/bodyApi';

export function layersOf(tree: Record<string, unknown>): BodyLayer[];
export function bodyFile(graphicFile: string | undefined): string | undefined;
export function isSkyBound(tree: Record<string, unknown>): boolean;
