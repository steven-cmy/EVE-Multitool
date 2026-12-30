import type { EffectState } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

/** @param thrust 引擎出力，0 到 1；不传时按 1 算，跟着引擎亮的另外标上 `thrust` */
export function glowsOf(
  hull: Source,
  faction: Source,
  groups: Set<string>,
  thrust?: number,
): EffectState;
