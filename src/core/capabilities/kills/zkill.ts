import type { BattleKillmail, ZkbInfo } from '@/core/capabilities/kills/types';

/**
 * zKillboard 公开 API 客户端（只用文档里的 `/api/{过滤}/`，不抓网页）。
 *
 * 约定（见 https://zkillboard.com/api/docs/）：
 * - 必须先给实体过滤；时间过滤只有 `pastSeconds`（3600 的倍数，最长 7 天）和 `year/month`；
 *   最多 100 页，每页最多 200 封，最新在前；不足 5 分钟的击杀不返回。
 * - 路径末尾要保留 `/`，不能带查询串。
 * - 限速 15 次/秒/IP；这里串行并保持更宽的间隔。429 按 `Retry-After` 等，
 *   5xx（含过大窗口返回的 503）退避重试几次。
 * - 浏览器不允许脚本设置 `User-Agent`，所以这里不设；需要描述性 UA 的部署由反代补。
 */

export const ZKILL_BASE = 'https://zkillboard.com/api';

export const ZKILL_ENTITY_TYPES = [
  'systemID',
  'constellationID',
  'regionID',
  'allianceID',
  'corporationID',
  'characterID',
  'killID',
] as const;
export type ZkillEntityType = (typeof ZKILL_ENTITY_TYPES)[number];

export interface ZkillQuery {
  entity: { type: ZkillEntityType; id: number };
  /** 只要这个舰船类型的（该实体用它出手，或丢了它） */
  shipTypeID?: number;
  /** 只要击杀或只要损失，不填就是两者 */
  side?: 'kills' | 'losses';
  /** 回溯秒数，3600 的整数倍，≤ 604800 */
  pastSeconds?: number;
  year?: number;
  month?: number;
  /** 1~100 */
  page?: number;
}

const MAX_PAST_SECONDS = 604_800;
const MAX_PAGE = 100;

const isPositiveInt = (value: number) => Number.isInteger(value) && value > 0;

/** 拼出 `/api/…/` 路径（不含域名）；参数不合法就抛错，免得白白打一次网络请求 */
export function buildZkillPath(query: ZkillQuery): string {
  const { entity, shipTypeID, side, pastSeconds, year, month, page } = query;
  if (!isPositiveInt(entity.id)) {
    throw new Error(`zkill: bad entity id ${entity.id}`);
  }
  const parts: string[] = [entity.type, String(entity.id)];
  if (shipTypeID !== undefined) {
    if (!isPositiveInt(shipTypeID)) throw new Error(`zkill: bad shipTypeID ${shipTypeID}`);
    parts.push('shipTypeID', String(shipTypeID));
  }
  if (side) {
    parts.push(side);
  }
  if (pastSeconds !== undefined) {
    if (!isPositiveInt(pastSeconds) || pastSeconds % 3600 !== 0 || pastSeconds > MAX_PAST_SECONDS) {
      throw new Error(`zkill: pastSeconds must be a multiple of 3600 up to ${MAX_PAST_SECONDS}`);
    }
    parts.push('pastSeconds', String(pastSeconds));
  }
  if (year !== undefined) {
    if (!isPositiveInt(year)) {
      throw new Error(`zkill: bad year ${year}`);
    }
    parts.push('year', String(year));
    if (month !== undefined) {
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        throw new Error(`zkill: bad month ${month}`);
      }
      parts.push('month', String(month));
    }
  } else if (month !== undefined) {
    throw new Error('zkill: month needs a year');
  }
  if (page !== undefined) {
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
      throw new Error(`zkill: page must be 1..${MAX_PAGE}`);
    }
    if (page > 1) {
      parts.push('page', String(page));
    }
  }
  return `/${parts.join('/')}/`;
}

interface RawZkillKillmail {
  killmail_id: number;
  killmail_time: string;
  solar_system_id: number;
  victim: {
    character_id?: number;
    corporation_id?: number;
    alliance_id?: number;
    faction_id?: number;
    ship_type_id: number;
    damage_taken: number;
    position?: { x: number; y: number; z: number };
  };
  attackers: {
    character_id?: number;
    corporation_id?: number;
    alliance_id?: number;
    faction_id?: number;
    ship_type_id?: number;
    damage_done: number;
    final_blow: boolean;
  }[];
  zkb?: {
    hash: string;
    totalValue?: number;
    points?: number;
    npc?: boolean;
    solo?: boolean;
    awox?: boolean;
    locationID?: number;
    labels?: string[];
  };
}

/** zKill 的一封击杀（ESI 击杀加 zkb 元数据）转成 BR 的归一化击杀 */
export function adaptZkillKillmail(raw: RawZkillKillmail): BattleKillmail {
  const zkb: ZkbInfo | undefined = raw.zkb && {
    totalValue: raw.zkb.totalValue ?? 0,
    points: raw.zkb.points ?? 0,
    npc: raw.zkb.npc ?? false,
    solo: raw.zkb.solo ?? false,
    awox: raw.zkb.awox ?? false,
    locationID: raw.zkb.locationID,
    labels: raw.zkb.labels ?? [],
  };
  return {
    killmailID: raw.killmail_id,
    hash: raw.zkb?.hash ?? '',
    time: raw.killmail_time,
    solarSystemID: raw.solar_system_id,
    position: raw.victim.position,
    zkb,
    victim: {
      characterID: raw.victim.character_id,
      corporationID: raw.victim.corporation_id,
      allianceID: raw.victim.alliance_id,
      factionID: raw.victim.faction_id,
      shipTypeID: raw.victim.ship_type_id,
      damageTaken: raw.victim.damage_taken,
    },
    attackers: raw.attackers.map((attacker) => ({
      characterID: attacker.character_id,
      corporationID: attacker.corporation_id,
      allianceID: attacker.alliance_id,
      factionID: attacker.faction_id,
      shipTypeID: attacker.ship_type_id,
      damageDone: attacker.damage_done,
      finalBlow: attacker.final_blow,
    })),
  };
}

/** `/api/stats/` 支持的实体（这里只列本站用到的） */
export type ZkillStatsType = 'characterID' | 'corporationID' | 'allianceID' | 'solarSystemID';

/** 统计接口返回的部分字段；新角色或没有记录时大多缺省 */
export interface ZkillStats {
  shipsDestroyed?: number;
  shipsLost?: number;
  iskDestroyed?: number;
  iskLost?: number;
  soloKills?: number;
  dangerRatio?: number;
  gangRatio?: number;
  soloRatio?: number;
  avgGangSize?: number;
  /** 统计生成时间（秒） */
  epoch?: number;
  topAllTime?: {
    type: string;
    data: { kills: number; shipTypeID?: number; solarSystemID?: number }[];
  }[];
  /**
   * 各星期几（0 = 周日）各小时（EVE 时间）的击杀数。一天可能是 24 项数组，也可能是只列非零小时的对象；
   * 同级还有 `max`、`days` 两个附带字段
   */
  activity?: Record<string, unknown>;
  /** 近期榜单；没有近期击杀时 values 为空 */
  topLists?: { type: string; values: { id: number; name: string; kills: number }[] }[];
}

/** 末尾的 `/kills/` 是榜单排序方式；不写会被 302 重定向 */
export function buildZkillStatsPath(type: ZkillStatsType, id: number): string {
  if (!isPositiveInt(id)) {
    throw new Error(`zkill: bad entity id ${id}`);
  }
  return `/stats/${type}/${id}/kills/`;
}

export interface ZkillClientOptions {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** 相邻两次网络请求的最小间隔 */
  minIntervalMs?: number;
  /** 5xx / 网络错误的重试次数（不含第一次） */
  maxRetries?: number;
  /** 响应没给 `Cache-Control: max-age` 时的缓存时长 */
  defaultTtlMs?: number;
  /** 429 没给 `Retry-After` 时等多久 */
  defaultRetryAfterMs?: number;
}

export class ZkillError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ZkillError';
  }
}

const parseMaxAgeMs = (header: string | null): number | undefined => {
  const match = /max-age=(\d+)/i.exec(header ?? '');
  return match ? Number(match[1]) * 1000 : undefined;
};

/**
 * 串行请求、内存缓存（按路径）、同一路径在途请求合并。
 * 击杀不可变，但列表会随新击杀变化，所以按响应头的缓存时长过期。
 */
export function createZkillClient(options: ZkillClientOptions = {}) {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const minIntervalMs = options.minIntervalMs ?? 750;
  const maxRetries = options.maxRetries ?? 2;
  const defaultTtlMs = options.defaultTtlMs ?? 3_600_000;
  const defaultRetryAfterMs = options.defaultRetryAfterMs ?? 60_000;

  const cache = new Map<string, { expiresAt: number; data: unknown }>();
  const inflight = new Map<string, Promise<unknown>>();
  let queue: Promise<unknown> = Promise.resolve();
  let lastRequestAt = 0;

  const request = async <T>(path: string, parse: (body: unknown) => T | undefined): Promise<T> => {
    let attempt = 0;
    for (;;) {
      const wait = lastRequestAt + minIntervalMs - now();
      if (wait > 0) {
        await sleep(wait);
      }
      lastRequestAt = now();

      let response: Response | undefined;
      let failure: ZkillError | undefined;
      try {
        response = await doFetch(`${ZKILL_BASE}${path}`, {
          headers: { Accept: 'application/json' },
        });
      } catch (error) {
        failure = new ZkillError(error instanceof Error ? error.message : 'network error');
      }

      if (response?.ok) {
        const body: unknown = await response.json();
        const data = parse(body);
        if (data === undefined) {
          const message =
            body && typeof body === 'object' && 'error' in body
              ? String(body.error)
              : 'bad response';
          throw new ZkillError(`zkill: ${message}`, response.status);
        }
        const ttl = parseMaxAgeMs(response.headers.get('cache-control')) ?? defaultTtlMs;
        cache.set(path, { expiresAt: now() + ttl, data });
        return data;
      }

      if (response) {
        if (response.status === 429) {
          const seconds = Number(response.headers.get('retry-after'));
          const delay = seconds > 0 ? seconds * 1000 : defaultRetryAfterMs;
          if (attempt >= maxRetries) {
            throw new ZkillError('zkill: rate limited', 429);
          }
          attempt += 1;
          await sleep(delay);
          continue;
        }
        if (response.status < 500) {
          throw new ZkillError(`zkill: HTTP ${response.status}`, response.status);
        }
        failure = new ZkillError(`zkill: HTTP ${response.status}`, response.status);
      }

      if (attempt >= maxRetries) {
        throw failure ?? new ZkillError('zkill: request failed');
      }
      attempt += 1;
      await sleep(5000 * attempt);
    }
  };

  /** 所有端点共用同一条队列、缓存和限速 */
  const load = <T>(path: string, parse: (body: unknown) => T | undefined): Promise<T> => {
    const cached = cache.get(path);
    if (cached && cached.expiresAt > now()) {
      return Promise.resolve(cached.data as T);
    }
    const running = inflight.get(path);
    if (running) {
      return running as Promise<T>;
    }
    const task = queue.then(() => request(path, parse));
    // 队列里前一个失败不能拖垮后一个
    queue = task.catch(() => undefined);
    const tracked = task.finally(() => inflight.delete(path));
    inflight.set(path, tracked);
    return tracked;
  };

  const getKillmails = (query: ZkillQuery): Promise<BattleKillmail[]> =>
    load(buildZkillPath(query), (body) =>
      Array.isArray(body) ? (body as RawZkillKillmail[]).map(adaptZkillKillmail) : undefined,
    );

  const getStats = (type: ZkillStatsType, id: number): Promise<ZkillStats> =>
    load(buildZkillStatsPath(type, id), (body) =>
      body && typeof body === 'object' && !Array.isArray(body) && !('error' in body)
        ? (body as ZkillStats)
        : undefined,
    );

  return { getKillmails, getStats };
}

export type ZkillClient = ReturnType<typeof createZkillClient>;
