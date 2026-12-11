/**
 * SDE 请求计数（只读，调试用）：每次 `getRecord` / `getTable` 真正向网络发请求时记一次，
 * 按表和去向分开数：
 * - backend：由后端 `/v1/sde` 应答；
 * - fallback：配了后端但后端没应答，退回直连 CCP（带限频）；
 * - direct：没配后端，直连 CCP。
 *
 * 浏览器控制台里运行 `__eveSdeStats()` 查看（表按请求数从多到少排）。
 */
export type SdeSource = 'backend' | 'fallback' | 'direct';

export interface SdeTableStats {
  table: string;
  backend: number;
  fallback: number;
  direct: number;
  total: number;
}

export interface SdeStatsSnapshot {
  total: number;
  backend: number;
  fallback: number;
  direct: number;
  tables: SdeTableStats[];
}

const counts = new Map<string, Record<SdeSource, number>>();

export function countSdeRequest(table: string, source: SdeSource): void {
  const row = counts.get(table) ?? { backend: 0, fallback: 0, direct: 0 };
  row[source]++;
  counts.set(table, row);
}

export function sdeStats(): SdeStatsSnapshot {
  const tables = [...counts.entries()]
    .map(([table, row]) => ({ table, ...row, total: row.backend + row.fallback + row.direct }))
    .sort((a, b) => b.total - a.total || a.table.localeCompare(b.table));
  const sum = (key: SdeSource) => tables.reduce((total, row) => total + row[key], 0);
  return {
    total: tables.reduce((total, row) => total + row.total, 0),
    backend: sum('backend'),
    fallback: sum('fallback'),
    direct: sum('direct'),
    tables,
  };
}

export function resetSdeStats(): void {
  counts.clear();
}

declare global {
  var __eveSdeStats: (() => SdeStatsSnapshot) | undefined;
}

if (typeof globalThis !== 'undefined') {
  globalThis.__eveSdeStats = () => {
    const snapshot = sdeStats();
    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table(snapshot.tables);
    }
    return snapshot;
  };
}
