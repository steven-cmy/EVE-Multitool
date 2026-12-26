import type { ModelBackdrop } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

export function previewNebula(scene: Source): string | undefined;
export function backdropOf(tree: Source): ModelBackdrop | undefined;
