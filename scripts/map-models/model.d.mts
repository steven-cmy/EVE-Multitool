import type { MeshArrays } from '../model-preview/decode.mjs';

interface Bone {
  parent: number;
  position: number[];
  rotation: number[];
  scale?: number[];
  inverse?: number[];
}
export interface PackRig {
  info: {
    bones: Bone[];
    bindings: number[];
    clips: Record<string, { duration: number; tracks: { bone: number; frames: number }[] }>;
  };
  data: Float32Array;
}

export function pickLevels(levels: readonly { lod: number; triangles: number }[]): {
  high: number;
  mid: number;
};
export function pickRock(levels: readonly { lod: number; triangles: number }[]): number;
export function restOf(
  rig: PackRig,
  controllers?: unknown[],
): { bones: Required<Bone>[]; motion?: Uint8Array };
/** 最远的一点离原点多远（米） */
export function reachOf(mesh: Pick<MeshArrays, 'position'>): number;
export function meshFile(
  mesh: MeshArrays & { bone?: Uint32Array; bindings?: number[] },
  bones?: Bone[],
): Uint8Array;
export function mapAreas(areas: readonly object[]): object[];
export function sideOf(bytes: number): number;
export function short<T>(value: T): T;
