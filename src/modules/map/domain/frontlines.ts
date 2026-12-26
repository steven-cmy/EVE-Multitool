/**
 * 势力战争星系的前线类型。ESI 和官网的数据里都没有，按 CCP 公布的规则从占领方和星门推算：
 * 和敌方占领的星系有星门相连的是前线，和己方前线相连的是指挥运作，其余是后方。
 */
import type { GateGraph } from '@/core/sde/gateRoute';
import type { FwSystem } from './activity';

export const FRONTS = ['frontline', 'command', 'rearguard'] as const;
export type Front = (typeof FRONTS)[number];

/** 交战的对方：加达里和盖伦特，米玛塔尔和艾玛 */
const ENEMIES: Record<number, number> = {
  500001: 500004,
  500004: 500001,
  500002: 500003,
  500003: 500002,
};
export const enemyOf = (faction: number): number | undefined => ENEMIES[faction];

export function frontsOf(
  war: ReadonlyMap<number, FwSystem>,
  graph: GateGraph,
): Map<number, Front> {
  const holder = (id: number) => war.get(id)?.occupier;
  const near = (id: number, test: (next: number) => boolean) => (graph.get(id) ?? []).some(test);
  const lines = new Set(
    [...war].flatMap(([id, { occupier }]) => {
      const enemy = enemyOf(occupier);
      return enemy && near(id, (next) => holder(next) === enemy) ? [id] : [];
    }),
  );
  const kind = (id: number, occupier: number): Front => {
    if (lines.has(id)) return 'frontline';
    return near(id, (next) => lines.has(next) && holder(next) === occupier)
      ? 'command'
      : 'rearguard';
  };
  return new Map([...war].map(([id, { occupier }]) => [id, kind(id, occupier)]));
}
