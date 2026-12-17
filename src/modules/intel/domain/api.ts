import { adaptBackendKill, zkillClient } from '@/core/capabilities/kills';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { backendBase, backendUrl } from '@/core/backend';
import type { components } from '@/core/backend/schema';
import { ESI_BASE } from '@/core/esi/constants';
import { esiFetch } from '@/core/esi/rateLimit';

export type LookupFailure = 'notFound' | 'request';

export class IntelError extends Error {
  constructor(readonly kind: LookupFailure) {
    super(kind);
    this.name = 'IntelError';
  }
}

export interface CharacterPublic {
  name: string;
  birthday: string;
  corporation_id: number;
  alliance_id?: number;
  security_status?: number;
}

export interface CorpHistoryEntry {
  corporation_id: number;
  record_id: number;
  start_date: string;
}

const esiJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await esiFetch(`${ESI_BASE}${path}`, init);
  if (response.status === 404 || response.status === 400 || response.status === 422) {
    throw new IntelError('notFound');
  }
  if (!response.ok) throw new IntelError('request');
  return (await response.json()) as T;
};

/** 纯数字当角色 ID；否则用 `/universe/ids` 做精确匹配 */
export async function resolveCharacterId(input: string): Promise<number> {
  const text = input.trim();
  if (/^\d+$/.test(text)) return Number(text);
  const data = await esiJson<{ characters?: { id: number }[] }>('/universe/ids', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([text]),
  });
  const id = data.characters?.[0]?.id;
  if (!id) throw new IntelError('notFound');
  return id;
}

export const loadCharacter = (id: number) => esiJson<CharacterPublic>(`/characters/${id}/`);

export const loadCorpHistory = (id: number) =>
  esiJson<CorpHistoryEntry[]>(`/characters/${id}/corporationhistory/`);

export const loadStats = (id: number) => zkillClient.getStats('characterID', id);

/** zKill 最近的击杀和损失（一页，最多 200 封） */
export const loadZkillKills = (id: number) =>
  zkillClient.getKillmails({ entity: { type: 'characterID', id } });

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

export const loadOwnKills = (id: number, range: Coverage) =>
  loadList(`/v1/kills/entity/character/${id}`, range);

export type Copresence = components['schemas']['Copresence'];

/** 同地点活动：后端一次算完；后端不可用或还没有这个接口时返回 undefined */
export const loadCopresence = (id: number) =>
  getJson<Copresence>(`/v1/kills/copresence/${id}?days=${WINDOW_DAYS}`);
