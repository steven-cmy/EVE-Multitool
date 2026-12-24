/**
 * 同一个星系里两座星门相距多远（public/sde/gate-positions.json，由 `npm run sde:index` 用 SDE 的
 * mapStargates 生成，单位 0.1 AU，约 420 KB）。只在估算过门时间时下载一次，之后常驻内存。
 */

/** system 里通往 a 的星门到通往 b 的星门，AU；查不到返回 undefined */
export type GateDistance = (system: number, a: number, b: number) => number | undefined;

export type GatePositionRow = [system: number, to: number, x: number, y: number, z: number];

/** 星系 ID 都小于 10^8，两个拼起来仍是安全整数 */
const keyOf = (system: number, to: number) => system * 1e8 + to;

export function buildGateDistance(rows: readonly GatePositionRow[]): GateDistance {
  const positions = new Map(rows.map(([system, to, x, y, z]) => [keyOf(system, to), [x, y, z]]));
  return (system, a, b) => {
    const [from, to] = [positions.get(keyOf(system, a)), positions.get(keyOf(system, b))];
    if (!from || !to) return undefined;
    return Math.hypot(from[0]! - to[0]!, from[1]! - to[1]!, from[2]! - to[2]!) / 10;
  };
}

let distance: Promise<GateDistance | undefined> | null = null;

/** 索引太旧、没有这个文件时返回 undefined（按平均距离估算），下次再试 */
export const loadGateDistance = (): Promise<GateDistance | undefined> => {
  distance ??= fetch(`${import.meta.env.BASE_URL}sde/gate-positions.json`)
    .then((response) => {
      if (!response.ok) throw new Error('SDE gate positions missing, run npm run sde:index');
      return response.json() as Promise<{ gates: GatePositionRow[] }>;
    })
    .then((file) => buildGateDistance(file.gates))
    .catch((error: unknown) => {
      console.warn('[sde] gate positions unavailable:', error);
      distance = null;
      return undefined;
    });
  return distance;
};
