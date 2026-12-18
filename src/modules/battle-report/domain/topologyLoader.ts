import { getSystemRow } from '@/core/industry';
import { loadGateGraph } from '@/core/sde/gates';
import { loadNpcNullSystems } from '@/core/sde/npcNull';
import { loadSystemPositions } from '@/core/sde/positions';
import type { Topology } from './battle';
import { loadBattleEnv } from './envLoader';
import { buildTopology } from './topology';

/** 读星门图、星系坐标、星系安等和 NPC 0.0 清单，组出战斗合并要用的 `Topology`；都在 SDE 索引里，只下载一次。同时填好虫洞驻地和建筑船型 */
export async function loadTopology(systems: number[]): Promise<Topology> {
  const [graph, positions, npcNullSystems, rows] = await Promise.all([
    loadGateGraph(),
    loadSystemPositions(),
    // 旧索引还没有这份清单时只是不判跳桥，战报照常出
    loadNpcNullSystems().catch(() => undefined),
    Promise.all(systems.map((id) => getSystemRow(id).catch(() => undefined))),
    loadBattleEnv(systems),
  ]);
  const security = new Map<number, number>();
  for (const row of rows) {
    if (row) security.set(row[0], row[4]);
  }
  return buildTopology({ graph, positions, security, npcNullSystems });
}
