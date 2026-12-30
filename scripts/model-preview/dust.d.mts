import type { decodeStill } from './decode.mjs';
import type {
  DustSource,
  EffectDust,
  ParticleEmitter,
  StillGrain,
} from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

/** 不发射、照模型里的顶点摆好的那种 */
export function stillEmitters(tree: object): Source[];
export function grainsOf(emitter: Source, points: ReturnType<typeof decodeStill>): StillGrain[];
/** 往哪一组里发射；写得不全的没有 */
export function sourceOf(emitter: Source): DustSource | undefined;
/**
 * @param burst 把显卡粒子的发射器写成 `ParticleEmitter`
 * @returns 没有老式粒子的是 undefined
 */
export function dustOf(
  node: Source,
  matrix: number[],
  burst: (emitter: Source) => ParticleEmitter,
): Omit<EffectDust, 'shown'> | undefined;
