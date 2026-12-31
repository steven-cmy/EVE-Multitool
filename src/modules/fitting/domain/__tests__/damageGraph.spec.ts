import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  damageAt,
  damageOverTime,
  fitTarget,
  profileTarget,
  type GraphAxis,
  type GraphMetric,
  type GraphOptions,
  type GraphParams,
  type GraphTarget,
  type ResistMode,
} from '../damageGraph';
import type { CombatProfile, DamageVector } from '../engine/combat';
import {
  computeCase,
  fixtureDir,
  initPyfaEngine,
  readFixture,
  type PyfaFixture,
} from './pyfaCase';

/** 伤害图和 PyFa 的 Damage Stats 图逐点对照；夹具生成方法见 scripts/pyfa-regression/README.md */

interface GraphCase {
  attacker: string;
  /** 另一个用例，或者预设目标（null 为无穷大） */
  target:
    | string
    | {
        resists: DamageVector;
        speed: number;
        signature: number | null;
        radius: number;
        hp: number | null;
      };
  resistMode: ResistMode;
  params: GraphParams;
  options: GraphOptions;
  points: [GraphAxis | 'time', GraphMetric | 'damage', number][];
  values: number[];
}

const fixture = readFixture<PyfaFixture & { graphs: GraphCase[] }>('graphs.json');

type Known = Record<string, Record<string, string>>;
const knownPath = join(fixtureDir, 'known.json');
const known: Known = existsSync(knownPath)
  ? (JSON.parse(readFileSync(knownPath, 'utf8')) as Known)
  : {};
const graphKey = (index: number, graph: GraphCase): string =>
  `graph:${index}:${graph.attacker}`;
const pointKey = (axis: string, metric: string, x: number): string => `${axis}:${metric}:${x}`;

beforeAll(initPyfaEngine);

function targetOf(graph: GraphCase, profiles: Map<string, CombatProfile>): GraphTarget {
  if (typeof graph.target === 'string') {
    return fitTarget(profiles.get(graph.target)!, graph.resistMode);
  }
  return profileTarget(graph.target);
}

/** 阶梯线在某一刻的值（跳变处取之后的） */
const valueAt = (points: { x: number; y: number }[], x: number): number =>
  points.reduce((last, point) => (point.x <= x ? point.y : last), 0);

const TOLERANCE = 1e-4;

/**
 * 允许的相对误差。目标装配本身两边算得就有出入的（见 known.json）放宽到 4%：
 * - 反应装甲：PyFa 用近似算法，抗性差几个百分点；
 * - 跳跃力场发生器：PyFa 把它的信号半径加成也算进叠加惩罚，被标记后的倍率不同。
 */
function toleranceOf(graph: GraphCase): number {
  const eft = typeof graph.target === 'string' ? fixture.efts[graph.target.split('#')[0]!]! : '';
  const adaptive = graph.options.resists && eft.includes('Reactive Armor Hardener');
  const jumpField = graph.options.projected && eft.includes('Micro Jump Field Generator');
  return adaptive || jumpField ? 0.04 : TOLERANCE;
}

/**
 * 目标动不了（攻城、堡垒状态，或预设速度为 0）时，PyFa 的速度横轴只要计入停滞网就恒为 0，画不出曲线；
 * 我们照样按给定的速度算，这种点不比较。
 */
const comparable = (graph: GraphCase, axis: string, target: GraphTarget): boolean =>
  axis !== 'targetSpeed' || !graph.options.projected || target.speed.value > 0;

describe('伤害图和 PyFa 对照', () => {
  it('每个取点都一致', () => {
    const profiles = new Map(
      fixture.cases.map((entry) => [entry.id, computeCase(entry, fixture, true).combat!]),
    );
    const wrong: string[] = [];
    const found = new Set<string>();
    let compared = 0;
    for (const [index, graph] of fixture.graphs.entries()) {
      const attacker = profiles.get(graph.attacker)!;
      const target = targetOf(graph, profiles);
      const tolerance = toleranceOf(graph);
      graph.points.forEach(([axis, metric, x], position) => {
        if (!comparable(graph, axis, target)) {
          return;
        }
        const expected = graph.values[position]!;
        const value =
          axis === 'time'
            ? valueAt(damageOverTime(metric, 400, attacker, target, graph.params, graph.options), x)
            : damageAt(
                axis,
                x,
                metric as GraphMetric,
                attacker,
                target,
                graph.params,
                graph.options,
              );
        compared += 1;
        if (Math.abs(value - expected) > tolerance * Math.max(Math.abs(expected), 1e-2)) {
          const caseKey = graphKey(index, graph);
          const entry = pointKey(axis, metric, x);
          if (known[caseKey]?.[entry]) {
            found.add(`${caseKey} ${entry}`);
          } else {
            wrong.push(
              `${index} ${graph.attacker} ${axis} ${metric} ${x}: ${expected} / ${value}`,
            );
          }
        }
      });
    }
    const fixed = Object.entries(known)
      .filter(([id]) => id.startsWith('graph:'))
      .flatMap(([id, fields]) =>
        Object.keys(fields)
          .filter((field) => !found.has(`${id} ${field}`))
          .map((field) => `${id} ${field} [${fields[field]}]`),
      );
    if (process.env.PYFA_SHOW) console.log(`${wrong.length}/${compared}\n${wrong.join('\n')}`);
    expect(compared).toBeGreaterThan(4000);
    expect(wrong, '新出现的伤害图不一致').toEqual([]);
    expect(fixed, '伤害图已经一致了，请从 known.json 删除').toEqual([]);
  }, 120_000);
});
