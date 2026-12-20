import { backendUrl, isBackendOnline } from '@/core/backend';
import type { components } from '@/core/backend/schema';
import type { BattleKillmail, ZkbInfo } from './types';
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
  fit: kill.fit?.map((item) => ({
    flag: item.flag,
    typeID: item.typeID,
    quantity: item.quantity,
  })),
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

/** 一次最多按 ID 读多少封（后端上限） */
const IDS_REQUEST_MAX = 1000;

export interface KillWindowSource {
  /** 后端还在向 zKill 补点数、价值等的击杀数；为 0 表示都齐了或后端不可用 */
  zkbPending(): number;
  /** 补全进度：当前这次查询里缺 zkb 的总封数，和其中已经补到的 */
  zkbProgress(): { done: number; total: number };
  /**
   * 这次查询里因 zKill 响应慢改走逐封的封数和其中已补到的；没有还在逐封补的返回 `undefined`。
   */
  zkbSlow(): Promise<{ done: number; total: number } | undefined>;
  /** 只按 ID 重读还缺 zkb 的那几封，返回这次读到带 zkb 的 */
  refillZkb(): Promise<BattleKillmail[]>;
  /** 把还缺的重新登记一次（用户点“刷新”时） */
  retryZkb(): Promise<void>;
  /** 换了一次查询：进度从零算（登记过的仍不重复登记） */
  resetZkb(): void;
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
  /** 当前查询里还没有 zkb 的击杀；每次取窗口只覆盖一部分击杀，不能用“最近一次”的数字代表整体 */
  const outstanding = new Set<number>();
  /** 当前查询里缺过 zkb 的全部击杀（进度的分母） */
  const tracked = new Set<number>();
  /** 本页已经登记过的，不再重复登记 */
  const registered = new Set<number>();
  /** 后端库里没有的，登记了也不会去取 */
  const unknown = new Set<number>();
  /** 按 ID 重读拿到的 zkb：窗口响应带缓存，之后读到的旧数据用它补上 */
  const filled = new Map<number, ZkbInfo>();

  /** 这次查询第一次登记前的后端累计数，慢查询按差值算 */
  let slowBase: Promise<KillsStatus | undefined> | undefined;

  const forget = (id: number) => {
    outstanding.delete(id);
    tracked.delete(id);
  };

  const post = async <T>(path: string, body: unknown): Promise<T | undefined> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(backendUrl(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      return response.ok ? ((await response.json()) as T) : undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  };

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

  /** 登记失败时撤掉记录，下次读到还会再试 */
  const register = async (ids: number[]): Promise<void> => {
    if (!ids.length) return;
    slowBase ??= getJson<KillsStatus>('/v1/kills/status');
    await slowBase;
    for (let at = 0; at < ids.length; at += ZKB_REQUEST_MAX) {
      const chunk = ids.slice(at, at + ZKB_REQUEST_MAX);
      for (const id of chunk) registered.add(id);
      const result = await post<components['schemas']['ZkbRequestResult']>('/v1/kills/zkb', {
        ids: chunk,
      });
      if (!result) {
        for (const id of chunk) {
          registered.delete(id);
          forget(id);
        }
      } else if (result.known === 0) {
        for (const id of chunk) {
          unknown.add(id);
          forget(id);
        }
      }
    }
  };

  /**
   * 把缺 zkb（点数、价值、NPC/Solo/Awox）的击杀登记给后端：这些只有 zKill 提供，
   * 由后端限速地取、存库，浏览器不直接访问 zKill。同一封本页只登记一次。
   * 后端说“已经补完”不算数：要等读到带 zkb 的才算。
   */
  const requestZkb = async (kills: BattleKillmail[]): Promise<void> => {
    const fresh: number[] = [];
    for (const kill of kills) {
      kill.zkb ??= filled.get(kill.killmailID);
      if (kill.zkb) {
        outstanding.delete(kill.killmailID);
      } else if (!unknown.has(kill.killmailID)) {
        outstanding.add(kill.killmailID);
        tracked.add(kill.killmailID);
        if (!registered.has(kill.killmailID)) fresh.push(kill.killmailID);
      }
    }
    await register(fresh);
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
    zkbProgress: () => ({ done: tracked.size - outstanding.size, total: tracked.size }),
    async zkbSlow() {
      const [before, after] = [await slowBase, await getJson<KillsStatus>('/v1/kills/status')];
      if (!before || !after) return undefined;
      const total = (after.zkbSlowKills ?? 0) - (before.zkbSlowKills ?? 0);
      const done = Math.max(0, (after.zkbSlowFilled ?? 0) - (before.zkbSlowFilled ?? 0));
      return total > done ? { done, total } : undefined;
    },
    async refillZkb() {
      const ids = [...outstanding];
      const found: BattleKillmail[] = [];
      for (let at = 0; at < ids.length; at += IDS_REQUEST_MAX) {
        const chunk = ids.slice(at, at + IDS_REQUEST_MAX);
        const list = await post<components['schemas']['KillList']>('/v1/kills/ids', { ids: chunk });
        if (!list) continue;
        const present = new Set<number>();
        for (const kill of list.kills.map(adaptBackendKill)) {
          present.add(kill.killmailID);
          if (!kill.zkb) continue;
          filled.set(kill.killmailID, kill.zkb);
          outstanding.delete(kill.killmailID);
          found.push(kill);
        }
        // 库里已经没有的（超过保留期等）不再等
        for (const id of chunk) {
          if (present.has(id)) continue;
          unknown.add(id);
          forget(id);
        }
      }
      return found;
    },
    async retryZkb() {
      await register([...outstanding]);
    },
    resetZkb() {
      outstanding.clear();
      tracked.clear();
      slowBase = undefined;
    },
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
