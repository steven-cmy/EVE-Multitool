import type { ModelRig } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

export const TRACK_SIZE: number;
export function rigOf(
  file: Source,
  curves: {
    decode(curve: Source, dimension: number): object;
    sample(
      out: number[],
      curve: object,
      time: number,
      cycle: boolean,
      duration: number,
    ): ArrayLike<number> & Iterable<number>;
  },
): { info: ModelRig; data: Float32Array } | undefined;
export function withWarp(rig?: ModelRig): ModelRig;
