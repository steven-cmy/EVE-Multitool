import { backendMeta, backendUrl, isBackendOnline, probeBackend } from '.';
import type { components } from './schema';

/**
 * 分享快照：把某个工具的结果存到后端（`share` 模块），拿回随机 id；别人用 id 读回来。
 * 后端没配置、没启用 share 模块时，`shareAvailable()` 为 false，页面不显示分享入口。
 */
export type ShareKind = 'appraisal';
export type SharedSnapshot = components['schemas']['ShareSnapshot'];

/** 与后端 `MAX_SNAPSHOT_BYTES` 一致 */
export const MAX_SNAPSHOT_BYTES = 1024 * 1024;
const TIMEOUT_MS = 20_000;

/** 失败原因：`offline`（后端不可用或没启用分享）、`network`、`too_large`、`rate_limited`、`failed` */
export class ShareError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** 后端在线且启用了 share 模块（响应式，探测完成后会更新） */
export const shareAvailable = (): boolean =>
  isBackendOnline() && (backendMeta.value?.modules.some((module) => module.id === 'share' && module.enabled) ?? false);

/** 刚打开页面时后端可能还在探测：等探测结束再判断 */
const ensureShare = async (): Promise<void> => {
  if (!isBackendOnline()) {
    await probeBackend();
  }
  if (!shareAvailable()) {
    throw new ShareError('offline');
  }
};

const call = async (
  fetchImpl: FetchLike,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(backendUrl(path), {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    return { status: response.status, body: await response.json().catch(() => undefined) };
  } catch {
    throw new ShareError('network');
  } finally {
    clearTimeout(timer);
  }
};

/** 保存一份快照，返回随机 id */
export async function createSnapshot(
  kind: ShareKind,
  data: object,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<string> {
  // 超过后端上限的不必发出去（字符数是字节数的下限，按 UTF-8 保守估）
  if (new TextEncoder().encode(JSON.stringify(data)).length > MAX_SNAPSHOT_BYTES) {
    throw new ShareError('too_large');
  }
  await ensureShare();
  const { status, body } = await call(fetchImpl, '/v1/share/snapshots', { kind, data });
  const id = (body as { id?: unknown } | undefined)?.id;
  if (status === 201 && typeof id === 'string') {
    return id;
  }
  if (status === 413) throw new ShareError('too_large');
  if (status === 429) throw new ShareError('rate_limited');
  throw new ShareError('failed');
}

/** 读一份快照；没有这个 id（过期、被清除、写错）返回 `undefined` */
export async function readSnapshot(
  id: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<SharedSnapshot | undefined> {
  await ensureShare();
  const { status, body } = await call(fetchImpl, `/v1/share/snapshots/${encodeURIComponent(id)}`);
  if (status === 404) return undefined;
  const snapshot = body as Partial<SharedSnapshot> | undefined;
  if (
    status !== 200 ||
    !snapshot ||
    typeof snapshot.id !== 'string' ||
    typeof snapshot.kind !== 'string' ||
    typeof snapshot.createdAt !== 'number' ||
    typeof snapshot.data !== 'object' ||
    snapshot.data === null
  ) {
    throw new ShareError('failed');
  }
  return snapshot as SharedSnapshot;
}

/** 分享链接：当前站点的页面地址加 `?share=<id>` */
export const SHARE_QUERY = 'share';
