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
export function evaluate(
  expression: string,
  variables: Record<string, number | ((...args: number[]) => number)>,
): number;
export function effectPaths(hull: Source, groups: Set<string>): string[];
export function effectsOf(
  trees: object[],
  hull: Source,
  faction: Source,
  groups: Set<string>,
  clips?: ModelRig['clips'],
): Omit<ModelEffects, 'profiles'>;
export const INTRO_FILE: string;
export function introOf(rig: Source): ModelIntro | undefined;
export function lightProfile(dds: Buffer): number[];
