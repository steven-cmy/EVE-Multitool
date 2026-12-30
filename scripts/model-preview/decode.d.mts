export function decodeEffectMesh(body: Uint8Array, index: number): Uint8Array;
export interface MeshArrays {
  position: Float32Array;
  normal: Float32Array;
  tangent: Float32Array;
  uv: Float32Array;
  indices: Uint32Array;
  areas: { start: number; count: number }[];
}
export function effectMeshOf(body: Uint8Array, index: number): MeshArrays;
/** 每个顶点一颗；`extra` 是几组贴图坐标 */
export function decodeStill(body: Uint8Array): { position: number[]; extra: number[][] }[];
export function decodeSpots(body: Uint8Array, index: number): Uint8Array;
export function decodeBlack(body: Uint8Array): Record<string, unknown>;
export function burntOf(raw: object, vertices: number): Float32Array;
