import type { Fit } from '@eveshipfit/dogma-engine';
import type { DroneMode, GraphAxis, GraphMetric, GraphOptions, ResistMode } from './damageGraph';
import type { DamageVector } from './engine/combat';
import { normalizeAngle } from './vectorDial';
import { TARGET_PRESETS, type TargetPreset } from './targetProfiles';

/** DPS 模拟的设置：跟着装配保存、撤销和分享，见 scenario.ts */

export type PlotAxis = GraphAxis | 'time';
export type PlotMetric = GraphMetric | 'damage';

/** 预设或自定义的目标 */
export interface ProfileTarget {
  kind: 'profile';
  /** 来自哪个预设；数值改过就不再带 */
  preset?: string;
  resists: DamageVector;
  /** 米/秒 */
  speed: number;
  /** null 为无穷大：命中和应用不打折扣 */
  signature: number | null;
  radius: number;
}

/** 另一套装配当目标；存的是当时的副本 */
export interface FitTarget {
  kind: 'fit';
  name: string;
  fit: Fit;
  skills: 'all5' | 'current';
  resistMode: ResistMode;
}

export type TargetSpec = ProfileTarget | FitTarget;

export interface GraphSettings {
  axis: PlotAxis;
  metric: PlotMetric;
  /** 横轴画到多少（米、秒、米/秒、米）；不设时按装配和目标自动 */
  range?: number;
  /** 横轴不是距离时用的距离（米）；不设时武器总在最佳射程内 */
  distance?: number;
  /** 占最大速度的比例 0–1，和与连线的夹角（度，-180 到 180） */
  attackerSpeed: number;
  attackerAngle: number;
  targetSpeed: number;
  targetAngle: number;
  options: GraphOptions;
  targets: TargetSpec[];
}

/** 同时比较的目标数，和曲线颜色数一致 */
export const MAX_TARGETS = 4;

export const PLOT_AXES: readonly PlotAxis[] = [
  'distance',
  'time',
  'targetSpeed',
  'targetSignature',
];
export const RESIST_MODES: readonly ResistMode[] = ['auto', 'shield', 'armor', 'hull', 'weighted'];
export const DRONE_MODES: readonly DroneMode[] = ['auto', 'follow', 'stay'];

/** 横轴能画到的最大值 */
export const AXIS_LIMIT: Record<PlotAxis, number> = {
  distance: 1_000_000,
  time: 2500,
  targetSpeed: 50_000,
  targetSignature: 100_000,
};

/** 累计伤害只有时间轴才有意义 */
export const metricsFor = (axis: PlotAxis): PlotMetric[] =>
  axis === 'time' ? ['dps', 'volley', 'damage'] : ['dps', 'volley'];

export const profileOf = (preset: TargetPreset): ProfileTarget => ({
  kind: 'profile',
  preset: preset.key,
  resists: [...preset.resists] as DamageVector,
  speed: preset.speed ?? 0,
  signature: preset.signature ?? null,
  radius: preset.radius ?? 0,
});

export const defaultGraph = (): GraphSettings => ({
  axis: 'distance',
  metric: 'dps',
  attackerSpeed: 0,
  attackerAngle: 90,
  targetSpeed: 1,
  targetAngle: 90,
  options: { resists: true, projected: true, lockRange: true, droneRange: true, drones: 'auto' },
  targets: [profileOf(TARGET_PRESETS.get('ideal')!)],
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const numberIn = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined;
const oneOf = <T extends string>(value: unknown, list: readonly T[], fallback: T): T =>
  list.includes(value as T) ? (value as T) : fallback;

function parseTarget(raw: unknown): TargetSpec[] {
  if (!isRecord(raw)) {
    return [];
  }
  if (raw.kind === 'profile') {
    const resists = Array.isArray(raw.resists) ? raw.resists : [];
    const preset = typeof raw.preset === 'string' && TARGET_PRESETS.has(raw.preset);
    return [
      {
        kind: 'profile',
        ...(preset ? { preset: raw.preset as string } : {}),
        resists: [0, 1, 2, 3].map((type) => numberIn(resists[type], 0, 1) ?? 0) as DamageVector,
        speed: numberIn(raw.speed, 0, AXIS_LIMIT.targetSpeed) ?? 0,
        signature: numberIn(raw.signature, 1, AXIS_LIMIT.targetSignature) ?? null,
        radius: numberIn(raw.radius, 0, 100_000) ?? 0,
      },
    ];
  }
  if (raw.kind === 'fit' && isRecord(raw.fit)) {
    const { ship, items } = raw.fit;
    if (!isRecord(ship) || typeof ship.type_id !== 'number' || !Array.isArray(items)) {
      return [];
    }
    return [
      {
        kind: 'fit',
        name: typeof raw.name === 'string' ? raw.name.slice(0, 100) : '',
        // 目标自己的附加条件不带进来，免得一层套一层
        fit: Object.fromEntries(
          Object.entries(raw.fit).filter(([key]) => key !== 'scenario'),
        ) as unknown as Fit,
        skills: raw.skills === 'current' ? 'current' : 'all5',
        resistMode: oneOf(raw.resistMode, RESIST_MODES, 'auto'),
      },
    ];
  }
  return [];
}

/** 外部来的设置：认不出的字段换成默认值；整个不是设置时返回 undefined */
export function parseGraph(raw: unknown): GraphSettings | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const base = defaultGraph();
  const axis = oneOf(raw.axis, PLOT_AXES, base.axis);
  const range = numberIn(raw.range, 1, AXIS_LIMIT[axis]);
  const distance = numberIn(raw.distance, 0, AXIS_LIMIT.distance);
  const options = isRecord(raw.options) ? raw.options : {};
  const flag = (key: 'resists' | 'projected' | 'lockRange' | 'droneRange'): boolean =>
    typeof options[key] === 'boolean' ? options[key] : base.options[key];
  return {
    axis,
    metric: oneOf(raw.metric, metricsFor(axis), 'dps'),
    ...(range === undefined ? {} : { range }),
    ...(distance === undefined ? {} : { distance }),
    attackerSpeed: numberIn(raw.attackerSpeed, 0, 1) ?? base.attackerSpeed,
    attackerAngle: normalizeAngle(numberIn(raw.attackerAngle, -360, 360) ?? base.attackerAngle),
    targetSpeed: numberIn(raw.targetSpeed, 0, 1) ?? base.targetSpeed,
    targetAngle: normalizeAngle(numberIn(raw.targetAngle, -360, 360) ?? base.targetAngle),
    options: {
      resists: flag('resists'),
      projected: flag('projected'),
      lockRange: flag('lockRange'),
      droneRange: flag('droneRange'),
      drones: oneOf(options.drones, DRONE_MODES, 'auto'),
      ...(options.approach === true ? { approach: true } : {}),
    },
    targets: Array.isArray(raw.targets)
      ? raw.targets.slice(0, MAX_TARGETS).flatMap(parseTarget)
      : base.targets,
  };
}
