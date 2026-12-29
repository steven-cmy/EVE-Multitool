import type { ModelBackdrop, ModelReflection } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

export function previewSky(scene: Source): string | undefined;
export function backdropOf(tree: Source): ModelBackdrop | undefined;
export function reflectionOf(tree: Source): Omit<ModelReflection, 'radius'>;
