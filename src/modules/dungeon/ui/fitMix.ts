import type { InjectionKey, Ref } from 'vue';
import type { Four } from '../domain/check';

/** “装配检查”里算过的那一套打出去的伤害；没算过，或者没有武器时没有 */
export interface FitMix {
  name: string;
  shares: Four;
}
export const FIT_MIX: InjectionKey<Ref<FitMix | undefined>> = Symbol('dungeon fit mix');
