/**
 * 势力战争星系的前线类型。ESI 和官网的数据里都没有，按 CCP 公布的规则从占领方和星门推算：
 * 和敌方的星系有星门相连的是前线（官网的算法：战区外的邻居按控制它的势力算，例如 Alparena 外的 Maut），
 * 和己方前线相连的是指挥运作，其余是后方。
 * 壁垒是战区外的高安星系，不能占领，名单固定。
 */
import type { GateGraph } from '@/core/sde/gateRoute';
import type { MapSystem } from '@/shared/route/types';
import type { FwSystem } from './activity';

export const FRONTS = ['frontline', 'command', 'rearguard', 'bulwark'] as const;
export type Front = (typeof FRONTS)[number];

/** 交战的对方：加达里和盖伦特，米玛塔尔和艾玛 */
const ENEMIES: Record<number, number> = {
  500001: 500004,
  500004: 500001,
  500002: 500003,
  500003: 500002,
};
/**
 * 各势力的壁垒星系。SDE、ESI 和官网都没有，从客户端 3857798 的 clientlocationlists 抄来
 * （列表 5058、5059、5060）。盖伦特的不在这个文件里，是 2026-12-26 对着游戏星图逐个认出来的。
 */
const BULWARKS: Record<number, number[]> = {
  500001: [
    30002794, 30002795, 30002798, 30002799, 30045321, 30045322, 30045323, 30045324, 30045325,
    30045326, 30045327,
  ],
  500002: [
    30002051, 30002054, 30002055, 30002506, 30002507, 30002508, 30002509, 30002512, 30002513,
  ],
  500004: [
    30003788, 30003830, 30003831, 30003832, 30005308, 30005309, 30005310, 30005311, 30005312,
    30005313, 30005314,
  ],
  500003: [
    30002969, 30002970, 30002971, 30002972, 30002973, 30002974, 30003064, 30003065, 30003066,
  ],
};
const BULWARK_OWNERS = new Map(
  Object.entries(BULWARKS).flatMap(([faction, ids]) =>
    ids.map((id) => [id, Number(faction)] as const),
  ),
);
/** 这个星系是哪个势力的壁垒 */
export const bulwarkOf = (system: number): number | undefined => BULWARK_OWNERS.get(system);

export const enemyOf = (faction: number): number | undefined => ENEMIES[faction];

export function frontsOf(
  war: ReadonlyMap<number, FwSystem>,
  graph: GateGraph,
  systems: ReadonlyMap<number, Pick<MapSystem, 'factionID'>>,
): Map<number, Front> {
  const holder = (id: number) => war.get(id)?.occupier ?? systems.get(id)?.factionID;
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
  return new Map<number, Front>([
    ...[...BULWARK_OWNERS.keys()].map((id) => [id, 'bulwark'] as const),
    ...[...war].map(([id, { occupier }]) => [id, kind(id, occupier)] as const),
  ]);
}
