import { adaptBackendKill, zkillClient } from '@/core/capabilities/kills';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { backendBase, backendUrl } from '@/core/backend';
import type { components } from '@/core/backend/schema';
import { ESI_BASE } from '@/core/esi/constants';
import { esiFetch } from '@/core/esi/rateLimit';
import type { EsiGet, EsiPost } from '@/core/esi/types';
import { eveWhoMoves, gone, stillHere } from './moves';
import { eveWhoRoster } from './roster';
import type { EntityKind } from './stats';

export type LookupFailure = 'notFound' | 'request';

export class IntelError extends Error {
  constructor(readonly kind: LookupFailure) {
    super(kind);
    this.name = 'IntelError';
  }
}

/** `description` 是游戏内富文本，用 `parseBio` 解析 */
export type CharacterPublic = EsiGet<'/characters/{character_id}'>;

export type CorpHistoryEntry = EsiGet<'/characters/{character_id}/corporationhistory'>[number];

const esiJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await esiFetch(`${ESI_BASE}${path}`, init);
  if (response.status === 404 || response.status === 400 || response.status === 422) {
    throw new IntelError('notFound');
  }
  if (!response.ok) throw new IntelError('request');
  return (await response.json()) as T;
};

export interface EntityRef {
  kind: EntityKind;
  id: number;
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const KINDS: EntityKind[] = ['character', 'corporation', 'alliance'];

/**
 * 名字走 `/universe/ids` 精确匹配（同名可能同时是角色和军团，全部返回）；
 * 纯数字走 `/universe/names` 问它是哪一类。
 */
export async function resolveEntity(input: string): Promise<EntityRef[]> {
  const text = input.trim();
  let found: EntityRef[];
  if (/^\d+$/.test(text)) {
    const rows = await esiJson<EsiPost<'/universe/names'>>('/universe/names', post([Number(text)]));
    found = rows.flatMap((row) =>
      KINDS.includes(row.category as EntityKind)
        ? [{ kind: row.category as EntityKind, id: row.id }]
        : [],
    );
  } else {
    const data = await esiJson<EsiPost<'/universe/ids'>>('/universe/ids', post([text]));
    found = KINDS.flatMap((kind) => {
      const id = data[`${kind}s`]?.[0]?.id;
      return id ? [{ kind, id }] : [];
    });
  }
  if (!found.length) throw new IntelError('notFound');
  return found;
}

export const loadCharacter = (id: number) => esiJson<CharacterPublic>(`/characters/${id}/`);

export const loadCorpHistory = (id: number) =>
  esiJson<CorpHistoryEntry[]>(`/characters/${id}/corporationhistory/`);

export type CorporationPublic = EsiGet<'/corporations/{corporation_id}'>;

export type AlliancePublic = EsiGet<'/alliances/{alliance_id}'>;

export const loadCorporation = (id: number) => esiJson<CorporationPublic>(`/corporations/${id}/`);
export const loadAllianceHistory = (id: number) =>
  esiJson<EsiGet<'/corporations/{corporation_id}/alliancehistory'>>(
    `/corporations/${id}/alliancehistory/`,
  );
export const loadAlliance = (id: number) => esiJson<AlliancePublic>(`/alliances/${id}/`);
export const loadAllianceCorps = (id: number) =>
  esiJson<EsiGet<'/alliances/{alliance_id}/corporations'>>(`/alliances/${id}/corporations/`);

/** 角色现在所在的军团；ESI 单次最多 1000 个 */
export async function loadAffiliations(ids: number[]) {
  const rows: EsiPost<'/characters/affiliation'> = [];
  for (let start = 0; start < ids.length; start += 1000) {
    rows.push(
      ...(await esiJson<typeof rows>(
        '/characters/affiliation/',
        post(ids.slice(start, start + 1000)),
      )),
    );
  }
  return rows;
}

/** 没有批量接口的逐个读取：限制并发，单个失败跳过并计数（限流走 esiFetch 自己的处理） */
export async function loadEach<T>(
  ids: number[],
  load: (id: number) => Promise<T>,
  concurrency = 6,
): Promise<{ found: Map<number, T>; failed: number }> {
  const found = new Map<number, T>();
  let failed = 0;
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++]!;
      try {
        found.set(id, await load(id));
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  return { found, failed };
}

export const loadStats = (kind: EntityKind, id: number) => zkillClient.getStats(`${kind}ID`, id);

/** zKill 上该实体用这艘船出手、或丢了这艘船的击杀（一页，最多 200 封） */
export const loadZkillShipKills = (kind: EntityKind, id: number, ship: number) =>
  zkillClient.getKillmails({ entity: { type: `${kind}ID`, id }, shipTypeID: ship });

/** zKill 最近的击杀和损失（一页，最多 200 封） */
export const loadZkillKills = (kind: EntityKind, id: number) =>
  zkillClient.getKillmails({ entity: { type: `${kind}ID`, id } });

// ---------- 本站击杀库（只读） ----------

export const WINDOW_DAYS = 90;
const TIMEOUT_MS = 30_000;

export interface Coverage {
  fromMs: number;
  toMs: number;
}

const getJson = async <T>(path: string): Promise<T | undefined> => {
  try {
    const response = await fetch(backendUrl(path), { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  }
};

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** 击杀库能回答的时间段：近 90 天和它实际覆盖范围的交集；后端不可用返回 undefined */
export async function killsCoverage(nowMs = Date.now()): Promise<Coverage | undefined> {
  // 不看 isBackendOnline：直接打开本页时后端探测可能还没做完；请求失败本来就按不可用处理
  if (!backendBase()) return undefined;
  const status = await getJson<components['schemas']['KillsStatus']>('/v1/kills/status');
  if (!status || status.caughtUpAt <= 0) return undefined;
  const fromMs = Math.max(status.coverageFrom * 1000, nowMs - WINDOW_DAYS * 86_400_000);
  const toMs = status.caughtUpAt * 1000;
  return fromMs < toMs ? { fromMs, toMs } : undefined;
}

export interface KillSample {
  kills: BattleKillmail[];
  /** 超过后端单次上限，结果不完整 */
  truncated: boolean;
}

const loadList = async (path: string, range: Coverage): Promise<KillSample | undefined> => {
  const query = `from=${iso(range.fromMs)}&to=${iso(range.toMs)}&limit=20000`;
  const list = await getJson<components['schemas']['KillList']>(
    `${path}${path.includes('?') ? '&' : '?'}${query}`,
  );
  return list && { kills: list.kills.map(adaptBackendKill), truncated: list.truncated };
};

const DAY_MS = 86_400_000;
const SAMPLE_CAP = 20_000;
const SLICE_TARGET = 10_000;

/**
 * 后端按时间升序截断，一次要整个窗口会丢掉最新的。所以从最新往回分段取：
 * 先取 7 天，再按密度决定下一段多长，够 `SAMPLE_CAP` 封就停。
 */
export async function loadOwnKills(
  kind: EntityKind,
  id: number,
  range: Coverage,
  ship?: number,
  /** 带上自己损失的装配 */
  fit?: boolean,
): Promise<KillSample | undefined> {
  const params = [ship ? `ship_type_id=${ship}` : '', fit ? 'fit=1' : ''].filter(Boolean);
  const path = `/v1/kills/entity/${kind}/${id}${params.length ? `?${params.join('&')}` : ''}`;
  const kills: BattleKillmail[] = [];
  let truncated = false;
  let to = range.toMs;
  let span = 7 * DAY_MS;
  while (to > range.fromMs && kills.length < SAMPLE_CAP) {
    const from = Math.max(range.fromMs, to - span);
    const slice = await loadList(path, { fromMs: from, toMs: to });
    if (!slice) return kills.length ? { kills, truncated: true } : undefined;
    if (slice.truncated && to - from > DAY_MS) {
      span = Math.max(DAY_MS, Math.floor((to - from) / 3));
      continue;
    }
    kills.push(...slice.kills);
    truncated ||= slice.truncated;
    span = slice.kills.length
      ? Math.max(DAY_MS, Math.floor(((to - from) * SLICE_TARGET) / slice.kills.length))
      : range.toMs - range.fromMs;
    // 两端都包含，下一段从前一秒开始
    to = from - 1000;
  }
  return { kills, truncated: truncated || to > range.fromMs };
}

export type Copresence = components['schemas']['Copresence'];

/** 同地点活动：后端一次算完；后端不可用或还没有这个接口时返回 undefined */
export const loadCopresence = (id: number) =>
  getJson<Copresence>(`/v1/kills/copresence/${id}?days=${WINDOW_DAYS}`);

export type AllianceChanges = components['schemas']['AllianceChanges'];

/** 联盟的军团进出：后端整理；缺的记录它在后台补，pending 为 0 前可以再取 */
export const loadAllianceChanges = (id: number) =>
  getJson<AllianceChanges>(`/v1/intel/alliance/${id}/changes`);

export type CorpMoves = components['schemas']['CorpMoves'];
export type CorpRoster = components['schemas']['CorpRoster'];

/**
 * 军团最近加入/离开：后端取 EveWho 并缓存。军团不存在抛 notFound；
 * 后端不可用（网络错误、5xx、没启用）抛 request，调用方可以改走前端直连。
 */
export async function loadBackendMoves(id: number): Promise<CorpMoves> {
  if (!backendBase()) throw new IntelError('request');
  let response: Response;
  try {
    response = await fetch(backendUrl(`/v1/intel/corporation/${id}/moves`), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new IntelError('request');
  }
  if (response.status === 404) throw new IntelError('notFound');
  if (!response.ok) throw new IntelError('request');
  return (await response.json()) as CorpMoves;
}

export const EVEWHO_BASE = 'https://evewho.com/api';
/** EveWho 要求每 30 秒不超过 10 次请求（https://github.com/zKillboard/evewho） */
const EVEWHO_LIMIT = 10;
const EVEWHO_WINDOW_MS = 30_000;
/** 和后端一样每个军团缓存一小时 */
const EVEWHO_CACHE_MS = 3_600_000;
const eveWhoCalls: number[] = [];
const eveWhoCache = new Map<number, CorpMoves>();
const eveWhoRosters = new Map<string, CorpRoster>();

/** 占用 `count` 次请求名额；这 30 秒里不够用就抛错 */
const takeEveWhoCalls = (count: number, now: number) => {
  while (eveWhoCalls.length && now - eveWhoCalls[0]! >= EVEWHO_WINDOW_MS) eveWhoCalls.shift();
  if (eveWhoCalls.length + count > EVEWHO_LIMIT) throw new IntelError('request');
  for (let i = 0; i < count; i++) eveWhoCalls.push(now);
};

/**
 * 后端取不到时前端直接问 EveWho（它的接口带 `Access-Control-Allow-Origin: *`）：
 * 两个接口各取第 1 页，规则和后端一样。浏览器不能设置 User-Agent，按默认发；遇到 429 或本页已用满限额就放弃，
 * 由调用方退回击杀推断。
 */
export async function loadEveWhoMoves(id: number): Promise<CorpMoves> {
  const now = Date.now();
  const cached = eveWhoCache.get(id);
  if (cached && now - cached.fetchedAt * 1000 < EVEWHO_CACHE_MS) return cached;
  takeEveWhoCalls(2, now);
  const page = async (kind: 'corpjoined' | 'corpdeparted') => {
    const response = await fetch(`${EVEWHO_BASE}/${kind}/${id}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) throw new IntelError('notFound');
    if (!response.ok) throw new IntelError('request');
    return eveWhoMoves(await response.json());
  };
  const [joined, departed] = await Promise.all([page('corpjoined'), page('corpdeparted')]);
  const moves: CorpMoves = {
    joined: stillHere(joined),
    departed: gone(departed),
    fetchedAt: Math.floor(Date.now() / 1000),
    source: 'evewho',
    stale: false,
  };
  eveWhoCache.set(id, moves);
  return moves;
}

/**
 * 军团现在的成员，一页 500 人：先问后端（它缓存 EveWho 的结果），后端不可用或没有这个接口时直连 EveWho。
 * EveWho 没有收录这个军团时抛 notFound。
 */
export async function loadRoster(id: number, page: number): Promise<CorpRoster> {
  if (backendBase()) {
    const response = await fetch(backendUrl(`/v1/intel/corporation/${id}/members?page=${page}`), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => undefined);
    if (response?.ok) return (await response.json()) as CorpRoster;
    if (response?.status === 404) {
      const body = (await response.json().catch(() => undefined)) as { error?: string } | undefined;
      if (body?.error === 'corporation_not_found') throw new IntelError('notFound');
    }
  }
  const now = Date.now();
  const key = `${id}:${page}`;
  const cached = eveWhoRosters.get(key);
  if (cached && now - cached.fetchedAt * 1000 < EVEWHO_CACHE_MS) return cached;
  takeEveWhoCalls(1, now);
  const response = await fetch(`${EVEWHO_BASE}/corplist/${id}/page/${page}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) throw new IntelError('notFound');
  if (!response.ok) throw new IntelError('request');
  const found = eveWhoRoster(await response.json(), page, Math.floor(now / 1000));
  eveWhoRosters.set(key, found);
  return found;
}
