import type {
  DustSource,
  EffectDust,
  ParticleEmitter,
} from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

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
