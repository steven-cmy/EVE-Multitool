import { adaptBackendKill } from '@/core/capabilities/kills';
import { backendUrl, isBackendOnline, probeBackend } from '@/core/backend';
import type { components } from '@/core/backend/schema';
import type { BattleKillmail } from './types';
import type { ShareState } from './shareState';
import { parseState } from './shareState';

/** 后端每次 `/missing`、`/ids` 最多接受这么多个 ID */
export const ID_BATCH = 1000;
const TIMEOUT_MS = 30_000;

export type FetchLike = (
  input: string,
  init?: { signal?: AbortSignal; method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** 保存或读取失败：`code` 是后端的错误码，或 `offline`、`network` */
export class ShareError extends Error {
  constructor(
    readonly code: string,
    readonly ids?: number[],
  ) {
    super(code);
  }
}

/** 后端还在探测（刚打开页面）时等探测结束；不在线返回 false */
const backendReady = async (): Promise<boolean> => {
  if (isBackendOnline()) return true;
  await probeBackend();
  return isBackendOnline();
};

const call = async <T>(
  fetchImpl: FetchLike,
  path: string,
  init?: { method: string; body: unknown },
): Promise<{ status: number; body: T | undefined }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(backendUrl(path), {
      signal: controller.signal,
      ...(init
        ? {
            method: init.method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(init.body),
          }
        : {}),
    });
    const body = (await response.json().catch(() => undefined)) as T | undefined;
    return { status: response.status, body };
  } catch {
    throw new ShareError('network');
  } finally {
    clearTimeout(timer);
  }
};

const batches = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

/** PNG 转 base64（分块转，避免大图一次展开参数栈溢出）；超过后端上限 2 MB 的不带 */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
async function blobToBase64(blob: Blob): Promise<string | undefined> {
  if (blob.size > MAX_IMAGE_BYTES) return undefined;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** 保存一份快照：库里缺的击杀由调用方带上（取自当前内存里的完整数据）；成功返回短码 */
export async function saveShare(
  input: { state: ShareState; kills: BattleKillmail[]; image?: Blob },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<string> {
  if (!(await backendReady())) throw new ShareError('offline');
  const ids = [...new Set(input.kills.map((kill) => kill.killmailID))];
  const missing = new Set<number>();
  for (const batch of batches(ids, ID_BATCH)) {
    const { status, body } = await call<{ missing: number[] }>(fetchImpl, '/v1/kills/missing', {
      method: 'POST',
      body: { ids: batch },
    });
    if (status !== 200 || !body) throw new ShareError('failed');
    for (const id of body.missing) missing.add(id);
  }
  // 归一化时从攻击者里拿掉的 NPC 放回去，后端存完整的击杀
  const extra = input.kills
    .filter((kill) => missing.has(kill.killmailID))
    .map((kill) => {
      const { npcAttackers, ...rest } = kill as BattleKillmail & {
        npcAttackers?: typeof kill.attackers;
      };
      return npcAttackers ? { ...rest, attackers: [...rest.attackers, ...npcAttackers] } : kill;
    });
  const image = input.image ? await blobToBase64(input.image) : undefined;
  const { status, body } = await call<{ code?: string; error?: string; ids?: number[] }>(
    fetchImpl,
    '/v1/kills/shares',
    {
      method: 'POST',
      body: {
        state: input.state,
        killIds: ids,
        kills: extra,
        ...(image ? { image } : {}),
      },
    },
  );
  if (status === 201 && body?.code) return body.code;
  throw new ShareError(body?.error ?? (status === 429 ? 'rate_limited' : 'failed'), body?.ids);
}

export interface LoadedShare {
  code: string;
  createdAt: number;
  state: ShareState;
  kills: BattleKillmail[];
}

/** 读一份快照和它用到的击杀；没有这个码返回 `undefined` */
export async function loadShare(
  code: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<LoadedShare | undefined> {
  if (!(await backendReady())) throw new ShareError('offline');
  const { status, body } = await call<components['schemas']['Share']>(
    fetchImpl,
    `/v1/kills/shares/${encodeURIComponent(code)}`,
  );
  if (status === 404) return undefined;
  if (status !== 200 || !body) throw new ShareError('failed');
  const state = parseState(body.state);
  if (!state) throw new ShareError('bad_state');
  const kills: BattleKillmail[] = [];
  for (const batch of batches(body.killIds, ID_BATCH)) {
    const result = await call<components['schemas']['KillList']>(fetchImpl, '/v1/kills/ids', {
      method: 'POST',
      body: { ids: batch },
    });
    if (result.status !== 200 || !result.body) throw new ShareError('failed');
    kills.push(...result.body.kills.map(adaptBackendKill));
  }
  return { code: body.code, createdAt: body.createdAt, state, kills };
}
