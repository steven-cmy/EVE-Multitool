import type {
  ModelEffects,
  ModelIntro,
  ModelRig,
} from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;
type Vector = readonly number[];

export function multiply(a: Vector, b: Vector): number[];
export function compose(translation?: Vector, rotation?: Vector, scaling?: Vector): number[];
export function sampleCurve(curve: Source, time: number): number;
export { evaluate } from './expression.mjs';
/** 摆在船体的哪里；没写的是原点、不转、1 倍 */
interface Place {
  translation?: Vector;
  rotation?: Vector;
  scaling?: Vector;
  /** 是活动特效 */
  event?: boolean;
}
export function effectPlaces(
  hull: Source,
  faction: Source,
  groups: Set<string>,
): ({ path: string } & Place)[];
export function effectsOf(
  placed: ({ tree: object } & Place)[],
  hull: Source,
  faction: Source,
  groups: Set<string>,
  clips?: ModelRig['clips'],
  variables?: Record<string, number>,
  stillOnly?: boolean,
): Omit<ModelEffects, 'profiles'>;
export const INTRO_FILE: string;
export function introOf(rig: Source): ModelIntro | undefined;
export function lightProfile(dds: Buffer): number[];
