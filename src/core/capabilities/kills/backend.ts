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
  init?: { signal?: AbortSignal; method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** 一次最多登记多少封（后端上限 5000） */
const ZKB_REQUEST_MAX = 5000;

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
  position: kill.position
    ? { x: kill.position.x, y: kill.position.y, z: kill.position.z }
    : undefined,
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
    factionID: orUndefined(kill.victim.factionID),
    shipTypeID: kill.victim.shipTypeID,
    damageTaken: kill.victim.damageTaken,
  },
  attackers: kill.attackers.map((attacker) => ({
    characterID: orUndefined(attacker.characterID),
    corporationID: orUndefined(attacker.corporationID),
    allianceID: orUndefined(attacker.allianceID),
    factionID: orUndefined(attacker.factionID),
    shipTypeID: orUndefined(attacker.shipTypeID),
    damageDone: attacker.damageDone,
    finalBlow: attacker.finalBlow,
  })),
});

const isoSeconds = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export interface KillWindowSource {
  /** 后端还在向 zKill 补点数、价值等的击杀数（最近一次登记的结果）；为 0 表示都齐了或后端不可用 */
  zkbPending(): number;
  /** 窗口内的击杀（新到旧）；后端不能保证完整时返回 `undefined` */
  getWindow(
    entity: ZkillQuery['entity'],
    fromMs: number,
    toMs: number,
  ): Promise<BattleKillmail[] | undefined>;
}

export function createBackendKillSource(
  fallback: Pick<ZkillClient, 'getKillmails'>,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  now: () => number = Date.now,
): Pick<ZkillClient, 'getKillmails'> & KillWindowSource {
  let cachedStatus: { at: number; status: KillsStatus | undefined } | undefined;
  /** 看到过、但还没有 zkb 的击杀；每次取窗口只覆盖一部分击杀，不能用“最近一次”的数字代表整体 */
  const outstanding = new Set<number>();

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

  /**
   * 把缺 zkb（点数、价值、NPC/Solo/Awox）的击杀登记给后端：这些只有 zKill 提供，
   * 由后端限速地逐封取、存库，浏览器不直接访问 zKill。失败一律忽略（数据只是暂时不全）。
   */
  const requestZkb = async (kills: BattleKillmail[]): Promise<void> => {
    for (const kill of kills) {
      if (kill.zkb) outstanding.delete(kill.killmailID);
    }
    const ids = kills
      .filter((kill) => !kill.zkb)
      .map((kill) => kill.killmailID)
      .slice(0, ZKB_REQUEST_MAX);
    if (ids.length === 0) {
      return;
    }
    for (const id of ids) outstanding.add(id);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(backendUrl('/v1/kills/zkb'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
        signal: controller.signal,
      });
      const result = response.ok
        ? ((await response.json()) as components['schemas']['ZkbRequestResult'])
        : undefined;
      // 只有登记失败或后端根本没有这批击杀时才不再等；后端说“已经补完”不算数：
      // 窗口响应带 30 秒缓存，手里的这份可能还是补完之前的，要等下次读到带 zkb 的才算
      if (!result || result.known === 0) {
        for (const id of ids) outstanding.delete(id);
      }
    } catch {
      for (const id of ids) outstanding.delete(id);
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
    zkbPending: () => outstanding.size,
    async getKillmails(query) {
      // 单封击杀先问后端，库里有就不用让浏览器去访问 zKill
      const { entity } = query;
      if (entity.type === 'killID' && isBackendOnline() && query.page === undefined) {
        const kill = await getJson<Kill>(`/v1/kills/kill/${entity.id}`);
        if (kill) {
          const adapted = adaptBackendKill(kill);
          await requestZkb([adapted]);
          return [adapted];
        }
      }
      return fallback.getKillmails(query);
    },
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
      if (
        !info ||
        info.caughtUpAt <= 0 ||
        fromMs < info.coverageFrom * 1000 ||
        toMs > info.caughtUpAt * 1000
      ) {
        return undefined;
      }
      const list = await getJson<components['schemas']['KillList']>(path);
      if (!list || list.truncated) {
        return undefined;
      }
      const kills = list.kills
        .map(adaptBackendKill)
        .filter((kill) => {
          const at = Date.parse(kill.time);
          return at >= fromMs && at <= toMs;
        })
        .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
      await requestZkb(kills);
      return kills;
    },
  };
}
