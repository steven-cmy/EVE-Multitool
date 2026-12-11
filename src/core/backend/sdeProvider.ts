import { backendMeta, backendUrl, isBackendOnline } from '.';

/**
 * SDE 只读缓存（后端 `/v1/sde`）的客户端：单条记录和小表。
 * 后端不在线、没开 `sde` 模块、请求失败时返回 `undefined`，调用方退回直连（带限频）。
 * 失败后一段时间内不再问后端，免得每个请求都先等一次超时。
 */
const TIMEOUT_MS = 15_000;
/** 后端出问题后，这么久之内直接走回退 */
export const BACKEND_COOLDOWN_MS = 30_000;
const MAX_COOLDOWN_MS = 120_000;

export type FetchLike = (
  input: string,
  init?: { signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}>;

let cooldownUntil = 0;

export const resetSdeBackendCooldown = (): void => {
  cooldownUntil = 0;
};

const hasSdeModule = (): boolean => backendMeta.value?.modules?.some((module) => module.id === 'sde' && module.enabled) ?? false;

/** 后端在线、开了 sde 模块、而且不在冷却期 */
export const canUseSdeBackend = (now = Date.now()): boolean =>
  isBackendOnline() && hasSdeModule() && now >= cooldownUntil;

const cool = (ms: number, now = Date.now()): void => {
  cooldownUntil = Math.max(cooldownUntil, now + Math.min(ms, MAX_COOLDOWN_MS));
};

type Raw = { status: 'ok'; response: Awaited<ReturnType<FetchLike>> } | { status: 'missing' } | undefined;

const call = async (path: string, fetchImpl: FetchLike): Promise<Raw> => {
  if (!canUseSdeBackend()) {
    return undefined;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(backendUrl(path), { signal: controller.signal });
    if (response.ok) {
      return { status: 'ok', response };
    }
    if (response.status === 404) {
      return { status: 'missing' };
    }
    if (response.status === 503 || response.status === 502) {
      const retry = Number(response.headers?.get('retry-after'));
      cool(retry > 0 ? retry * 1000 : BACKEND_COOLDOWN_MS);
    }
    return undefined;
  } catch {
    cool(BACKEND_COOLDOWN_MS);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
};

/** 单条记录；后端明确说没有这条记录时返回 `{ status: 'missing' }` */
export async function backendSdeRecord(
  table: string,
  id: number,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<{ status: 'ok'; data: unknown } | { status: 'missing' } | undefined> {
  const raw = await call(`/v1/sde/${encodeURIComponent(table)}/${id}`, fetchImpl);
  if (!raw) {
    return undefined;
  }
  if (raw.status === 'missing') {
    return raw;
  }
  try {
    return { status: 'ok', data: await raw.response.json() };
  } catch {
    return undefined;
  }
}

/** 小表的 JSON Lines 原文 */
export async function backendSdeTable(
  table: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<string | undefined> {
  const raw = await call(`/v1/sde/${encodeURIComponent(table)}`, fetchImpl);
  if (raw?.status !== 'ok') {
    return undefined;
  }
  try {
    return await raw.response.text();
  } catch {
    return undefined;
  }
}
