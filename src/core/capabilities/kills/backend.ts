import { backendUrl, isBackendOnline } from '@/core/backend';
import type { components } from '@/core/backend/schema';
import type { BattleKillmail } from './types';
import type { ZkillClient, ZkillQuery } from './zkill';

/**
 * 后端击杀库（`/v1/kills`）：把“某星系/某实体在某时间窗口内的全部击杀”变成一次请求，
 * 不用再对 zKill 做倍增 + 二分翻页。
 *
 * 只在后端数据保证完整时才用：窗口必须落在后端的覆盖范围里（`coverageFrom` 之后、
 * 采集器追平时间 `caughtUpAt` 之前），否则返回 `undefined`，由调用方走 zKill 直连。
 * 任何失败（离线、超时、被截断、未知实体类型）也一律返回 `undefined`。
 */
type Kill = components['schemas']['Kill'];
type KillsStatus = components['schemas']['KillsStatus'];

export type FetchLike = (
  input: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

const REQUEST_TIMEOUT_MS = 20_000;
const STATUS_TTL_MS = 15_000;

const ENTITY_KIND: Partial<Record<ZkillQuery['entity']['type'], string>> = {
  characterID: 'character',
  corporationID: 'corporation',
  allianceID: 'alliance',
};

const orUndefined = <T>(value: T | null | undefined): T | undefined => value ?? undefined;

export const adaptBackendKill = (kill: Kill): BattleKillmail => ({
  killmailID: kill.killmailID,
  hash: kill.hash,
  time: kill.time,
  solarSystemID: kill.solarSystemID,
  position: kill.position ? { x: kill.position.x, y: kill.position.y, z: kill.position.z } : undefined,
  zkb: kill.zkb
    ? {
        totalValue: kill.zkb.totalValue,
        points: kill.zkb.points,
        npc: kill.zkb.npc,
        solo: kill.zkb.solo,
        awox: kill.zkb.awox,
        locationID: orUndefined(kill.zkb.locationID),
        labels: kill.zkb.labels,
      }
    : undefined,
  items: kill.items?.map((item) => ({ typeID: item.typeID, quantity: item.quantity })),
  victim: {
    characterID: orUndefined(kill.victim.characterID),
    corporationID: orUndefined(kill.victim.corporationID),
    allianceID: orUndefined(kill.victim.allianceID),
    shipTypeID: kill.victim.shipTypeID,
    damageTaken: kill.victim.damageTaken,
  },
  attackers: kill.attackers.map((attacker) => ({
    characterID: orUndefined(attacker.characterID),
    corporationID: orUndefined(attacker.corporationID),
    allianceID: orUndefined(attacker.allianceID),
    shipTypeID: orUndefined(attacker.shipTypeID),
    damageDone: attacker.damageDone,
    finalBlow: attacker.finalBlow,
  })),
});

const isoSeconds = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export interface KillWindowSource {
  /** 窗口内的击杀（新到旧）；后端不能保证完整时返回 `undefined` */
  getWindow(entity: ZkillQuery['entity'], fromMs: number, toMs: number): Promise<BattleKillmail[] | undefined>;
}

export function createBackendKillSource(
  fallback: Pick<ZkillClient, 'getKillmails'>,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  now: () => number = Date.now,
): Pick<ZkillClient, 'getKillmails'> & KillWindowSource {
  let cachedStatus: { at: number; status: KillsStatus | undefined } | undefined;

  const getJson = async <T>(path: string): Promise<T | undefined> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(backendUrl(path), { signal: controller.signal });
      return response.ok ? ((await response.json()) as T) : undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  };

  const status = async (): Promise<KillsStatus | undefined> => {
    if (cachedStatus && now() - cachedStatus.at < STATUS_TTL_MS) {
      return cachedStatus.status;
    }
    const fresh = await getJson<KillsStatus>('/v1/kills/status');
    cachedStatus = { at: now(), status: fresh };
    return fresh;
  };

  return {
    getKillmails: (query) => fallback.getKillmails(query),
    async getWindow(entity, fromMs, toMs) {
      if (!isBackendOnline() || fromMs > toMs) {
        return undefined;
      }
      let path: string;
      const range = `from=${isoSeconds(Math.floor(fromMs / 1000) * 1000)}&to=${isoSeconds(Math.ceil(toMs / 1000) * 1000)}&limit=20000`;
      if (entity.type === 'systemID') {
        path = `/v1/kills/window?system=${entity.id}&${range}`;
      } else if (ENTITY_KIND[entity.type]) {
        path = `/v1/kills/entity/${ENTITY_KIND[entity.type]}/${entity.id}?${range}`;
      } else {
        return undefined;
      }
      const info = await status();
      if (!info || info.caughtUpAt <= 0 || fromMs < info.coverageFrom * 1000 || toMs > info.caughtUpAt * 1000) {
        return undefined;
      }
      const list = await getJson<components['schemas']['KillList']>(path);
      if (!list || list.truncated) {
        return undefined;
      }
      return list.kills
        .map(adaptBackendKill)
        .filter((kill) => {
          const at = Date.parse(kill.time);
          return at >= fromMs && at <= toMs;
        })
        .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
    },
  };
}
