import type { Topology } from './battle';

/** 虫洞空间的星系 ID 从 31000000 开始 */
export const WORMHOLE_SYSTEM_MIN = 31_000_000;

export interface TopologyInput {
  /** 星门邻接表 */
  graph: ReadonlyMap<number, readonly number[]>;
  /** 星系 → 位置（0.001 光年） */
  positions: ReadonlyMap<number, readonly [number, number, number]>;
  /** 星系 → 安等；未知的星系当作可以点诱导 */
  security: ReadonlyMap<number, number>;
  /** 有势力归属的负安等星系（NPC 0.0、Pochven）；没给时不知道哪些是玩家主权，一律不判跳桥 */
  npcNullSystems?: ReadonlySet<number>;
  /** 星门跳数上限，超过就当不可达（省掉整图搜索） */
  maxJumps?: number;
}

const UNITS_PER_LY = 1000;

/** 由 SDE 数据组出 `Topology`；星门跳数按起点做广度优先并缓存 */
export function buildTopology(input: TopologyInput): Topology {
  const limit = input.maxJumps ?? 6;
  const cache = new Map<number, Map<number, number>>();

  const from = (origin: number): Map<number, number> => {
    let seen = cache.get(origin);
    if (seen) return seen;
    seen = new Map([[origin, 0]]);
    let frontier = [origin];
    for (let depth = 1; depth <= limit && frontier.length > 0; depth += 1) {
      const next: number[] = [];
      for (const id of frontier) {
        for (const neighbour of input.graph.get(id) ?? []) {
          if (!seen.has(neighbour)) {
            seen.set(neighbour, depth);
            next.push(neighbour);
          }
        }
      }
      frontier = next;
    }
    cache.set(origin, seen);
    return seen;
  };

  return {
    gateJumps: (a, b) => from(a).get(b),
    lightYears: (a, b) => {
      const pa = input.positions.get(a);
      const pb = input.positions.get(b);
      if (!pa || !pb) return undefined;
      return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) / UNITS_PER_LY;
    },
    isWormhole: (id) => id >= WORMHOLE_SYSTEM_MIN,
    isSovNullsec: (id) =>
      id < WORMHOLE_SYSTEM_MIN &&
      (input.security.get(id) ?? 0) < 0 &&
      input.npcNullSystems?.has(id) === false,
    canCyno: (id) => id >= WORMHOLE_SYSTEM_MIN || (input.security.get(id) ?? 0) < 0.5,
  };
}
