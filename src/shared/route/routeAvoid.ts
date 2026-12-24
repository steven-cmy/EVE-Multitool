/**
 * 要避开的星系和星门（纯函数）。来源可以有好几个：用户自己列的星系，或别的数据（例如堵门）给出的列表。
 * - systems：过门和跳跃都不经过，也不在那里落地；起点、途经点、终点是用户指定的，照样去。
 * - gates：gateKey(所在星系, 通往的星系)；这座星门两个方向都不走，跳跃不受影响。
 */
export interface RouteAvoid {
  systems: ReadonlySet<number>;
  gates: ReadonlySet<string>;
}

export const NOTHING_TO_AVOID: RouteAvoid = { systems: new Set(), gates: new Set() };

export const gateKey = (system: number, to: number): string => `${system}>${to}`;

export const mergeAvoid = (...sources: readonly RouteAvoid[]): RouteAvoid => ({
  systems: new Set(sources.flatMap((source) => [...source.systems])),
  gates: new Set(sources.flatMap((source) => [...source.gates])),
});

/** 从 a 到 b 会不会用到要避开的星门：从它出去，或从它进来 */
export const gateAvoided = ({ gates }: RouteAvoid, a: number, b: number): boolean =>
  gates.size > 0 && (gates.has(gateKey(a, b)) || gates.has(gateKey(b, a)));
