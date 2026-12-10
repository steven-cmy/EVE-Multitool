import { getSystemRow } from '@/core/industry';
import { loadGateGraph } from '@/core/sde/gates';
import { loadSystemPositions } from '@/core/sde/positions';
import type { Topology } from './battle';
import { buildTopology } from './topology';

/** 读星门图、星系坐标、星系安等，组出战斗合并要用的 `Topology`；三份数据都在 SDE 索引里，只下载一次 */
export async function loadTopology(systems: number[]): Promise<Topology> {
  const [graph, positions, rows] = await Promise.all([
    loadGateGraph(),
    loadSystemPositions(),
    Promise.all(systems.map((id) => getSystemRow(id).catch(() => undefined))),
  ]);
  const security = new Map<number, number>();
  for (const row of rows) {
    if (row) security.set(row[0], row[4]);
  }
  return buildTopology({ graph, positions, security });
}
