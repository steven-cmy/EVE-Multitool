/**
 * 近 24 小时 / 7 天的全图击杀汇总。ESI 只给近 1 小时，更长的时间段要后端的 `/v1/kills/heat`。
 * 另外读一次 `/v1/kills/status`：后端数据覆盖不到整个时间段时要告诉用户。
 */
import { backendBase, backendUrl } from '@/core/backend';

export type KillPeriod = 1 | 24 | 168;
export const KILL_PERIODS: KillPeriod[] = [1, 24, 168];

export interface HeatSystem {
  kills: number;
  npcKills: number;
  podKills: number;
  value: number;
  /** 参加势力战争的角色损失的舰船；旧后端没有这一项 */
  militiaKills?: number;
}

export interface Heat {
  systems: ReadonlyMap<number, HeatSystem>;
  /** 后端只从这个时间（秒）起有完整数据，且晚于所选时间段的起点 */
  partialSince?: number;
}

interface HeatBody {
  generatedAt: number;
  systems: (HeatSystem & { systemId: number })[];
}

/** 和后端的 `max-age` 一致 */
const TTL_MS = 60_000;

const cache = new Map<KillPeriod, { at: number; value: Promise<Heat> }>();

const getJson = async <T>(path: string, fetchImpl: typeof fetch): Promise<T> => {
  const response = await fetchImpl(backendUrl(path));
  if (!response.ok) throw new Error(`backend ${response.status}`);
  return (await response.json()) as T;
};

const load = async (hours: KillPeriod, fetchImpl: typeof fetch): Promise<Heat> => {
  const [body, status] = await Promise.all([
    getJson<HeatBody>(`/v1/kills/heat?hours=${hours}`, fetchImpl),
    getJson<{ coverageFrom: number }>('/v1/kills/status', fetchImpl).catch(() => undefined),
  ]);
  const start = body.generatedAt - hours * 3600;
  return {
    systems: new Map(body.systems.map(({ systemId, ...row }) => [systemId, row])),
    partialSince: status && status.coverageFrom > start ? status.coverageFrom : undefined,
  };
};

export function loadKillHeat(hours: KillPeriod, fetchImpl: typeof fetch = fetch): Promise<Heat> {
  if (!backendBase()) return Promise.reject(new Error('no backend'));
  const hit = cache.get(hours);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = load(hours, fetchImpl).catch((error) => {
    cache.delete(hours);
    throw error;
  });
  cache.set(hours, { at: Date.now(), value });
  return value;
}
