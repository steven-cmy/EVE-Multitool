import type { CloudVolume, EffectCloud } from '../../src/modules/items/ui/preview/modelApi';

/** 只认受损星门的那一种，别的没有 */
export function cloudOf(
  node: Record<string, unknown>,
  matrix: number[],
): Omit<EffectCloud, 'shown'> | undefined;
/** 两份 `.vta`；读不通时报错 */
export function cloudVolume(density: Uint8Array, temperature: Uint8Array): Promise<CloudVolume>;
