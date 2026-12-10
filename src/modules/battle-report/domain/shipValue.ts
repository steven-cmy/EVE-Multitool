import { getReferencePrices } from '@/core/capabilities/prices';
import type { BattleKillmail } from './types';

/**
 * 没有 zKill 的 `zkb`（来自后端的历史归档，或只走 ESI）的击杀，ISK 用舰体的 ESI 平均价估算。
 * 只算舰体，不含装备和货舱，所以是下限估计；有 `zkb.totalValue` 的击杀不受影响。
 */
const TTL_MS = 6 * 3_600_000;

let table = new Map<number, number>();
let loadedAt = 0;
let loading: Promise<void> | undefined;

export const estimateShipValue = (shipTypeID: number): number => table.get(shipTypeID) ?? 0;

/** 测试或换数据源时直接给一张价格表 */
export function setShipValues(values: Map<number, number>): void {
  table = values;
  loadedAt = Date.now();
}

/** 载入（并缓存）ESI 平均价表；失败时静默，估值保持 0 */
export async function ensureShipValues(): Promise<void> {
  if (loadedAt && Date.now() - loadedAt < TTL_MS) return;
  loading ??= (async () => {
    try {
      const refs = await getReferencePrices();
      table = new Map([...refs.values()].map((ref) => [ref.typeId, ref.averagePrice || ref.adjustedPrice || 0]));
      loadedAt = Date.now();
    } catch {
      // 估价只是辅助，取不到就不估
    } finally {
      loading = undefined;
    }
  })();
  await loading;
}

/** 窗口里有没有缺 zkb 的击杀；有才需要去取价格表 */
export const needsEstimate = (kills: BattleKillmail[]): boolean => kills.some((kill) => !kill.zkb);
