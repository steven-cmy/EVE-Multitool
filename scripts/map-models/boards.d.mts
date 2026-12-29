import type { EffectState } from '../../src/modules/items/ui/preview/modelApi';
import type { MeshArrays } from '../model-preview/decode.mjs';

export interface Board {
  usage: number;
  position: [number, number, number];
  rotation: [number, number, number, number];
  scaling: [number, number, number];
  bone?: number;
}
export interface Poster {
  matrix: number[];
  bone?: number;
  /** 轮换的图片，客户端里的路径 */
  images: string[];
}
export interface BoardsHead {
  boards: Board[];
  posters: Poster[];
}

interface Tools {
  read(name: string): Promise<Uint8Array | undefined>;
  has(name: string): Promise<boolean>;
  decodeBlack(body: Uint8Array): Record<string, unknown>;
  effectMeshOf(body: Uint8Array, index: number): MeshArrays;
  log(message: string): void;
}
interface Place {
  path: string;
  tree: object;
  /** 是宣传海报 */
  event?: boolean;
}

export function boardsFile(
  source: {
    hull: object;
    trees: Place[];
    stillOf(trees: Place[]): Promise<Pick<EffectState, 'meshes'>>;
    bones?: number[];
  },
  tools: Tools,
): Promise<Uint8Array | undefined>;
export function extrasFile(
  source: { still: Pick<EffectState, 'meshes'>; gate: boolean; bones?: number[] },
  tools: Pick<Tools, 'read' | 'effectMeshOf' | 'log'>,
): Promise<Uint8Array | undefined>;
