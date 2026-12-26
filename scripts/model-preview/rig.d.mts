import type { ModelRig, Pose } from '../../src/modules/items/ui/preview/modelApi';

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
  clipNames?: Record<string, string[]>,
): { info: ModelRig; data: Float32Array } | undefined;
export const TURRET_CLIPS: Record<string, string[]>;
export const MOUNTED_CLIPS: Record<string, string[]>;
export function startOf(rig: ModelRig, controllers?: unknown[]): Pose;
export function withWarp(rig?: ModelRig): ModelRig;
