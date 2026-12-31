import type { MeshArrays } from './decode.mjs';

export function join(parts: readonly ArrayBufferView[]): Uint8Array<ArrayBuffer>;
export function joinEffectMesh(mesh: MeshArrays): Uint8Array<ArrayBuffer>;
