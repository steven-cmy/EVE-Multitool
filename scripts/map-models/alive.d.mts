import type {
  EffectBeam,
  EffectFlare,
  EffectMesh,
  EffectState,
  EffectTraffic,
  HullLight,
} from '../../src/modules/items/ui/preview/modelApi';
import type { MeshArrays } from '../model-preview/decode.mjs';
import type { PackedHead } from './packed.mjs';

/** 面片的形状，一个接着一段二进制 */
export type ShapeHead = PackedHead & { areas: { start: number; count: number }[] };
export interface LightsHead {
  lights: HullLight[];
  flares: EffectFlare[];
  /** `geometry` 是 `shapes` 里的编号 */
  meshes: EffectMesh[];
  shapes: ShapeHead[];
}
/** `routes`、`spots` 是第几段二进制 */
export interface ParticlesHead {
  beams: EffectBeam[];
  traffic: EffectTraffic[];
}

interface Tools {
  read(name: string): Promise<Uint8Array | undefined>;
  effectMeshOf(body: Uint8Array, index: number): MeshArrays;
  decodeSpots(body: Uint8Array, index: number): Uint8Array;
  log(message: string): void;
}
type Still = Pick<EffectState, 'flares' | 'meshes' | 'beams' | 'traffic'>;

export function boneFrom(bindings?: readonly number[]): <T extends { bone?: number }>(item: T) => T;
export function lightsFile(
  source: { lights: HullLight[]; still: Still; gate: boolean; bones?: number[] },
  tools: Tools,
): Promise<Uint8Array | undefined>;
export function particlesFile(
  source: { still: Still; bones?: number[] },
  tools: Tools,
): Promise<Uint8Array | undefined>;
