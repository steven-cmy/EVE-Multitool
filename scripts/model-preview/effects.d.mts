import type { EffectState, ModelIntro } from '../../src/modules/items/ui/preview/modelApi';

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
  variables?: Record<string, number>,
): EffectState;
/** 清单里的这一项看不见 */
export function unseen(item: object): boolean;
/** 有没有能启动、关闭的星门曲线 */
export function hasGate(node: unknown): boolean;
/** 船体配方里的灯位，组名是小写的 */
export function locatorsOf(hull: Source): Map<string, object[]>;
export const INTRO_FILE: string;
export function introOf(rig: Source): ModelIntro | undefined;
export function lightProfile(dds: Buffer): number[];

/** 一条曲线这一刻的值：一个数，或者颜色的四个数；不认识的是 undefined */
export function curveValue(
  curve: object,
  time: number,
  faction: object,
): number | number[] | undefined;
