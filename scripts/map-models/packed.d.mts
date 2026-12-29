export interface PackedHead {
  vertices: number;
  indices: number;
  /** 每个分量的最小值和最大值 */
  position: [number, number][];
  uv: [number, number][];
  bones: boolean;
}
export interface PackMesh {
  position: Float32Array;
  normal: Float32Array;
  tangent: Float32Array;
  uv: Float32Array;
  bone?: ArrayLike<number> & { some(test: (value: number) => boolean): boolean };
  indices: Uint32Array;
}
export interface UnpackedMesh {
  position: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  tangent: Float32Array<ArrayBuffer>;
  uv: Float32Array<ArrayBuffer>;
  bone?: Uint8Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
}
export function packMesh(mesh: PackMesh): { head: PackedHead; body: Uint8Array<ArrayBuffer> };
export function unpackMesh(head: PackedHead, body: Uint8Array): UnpackedMesh;
