import { readonly, ref, watch } from 'vue';
import { backendBaseConfig } from '@/core/runtimeConfig';
import type { components } from './schema';

/**
 * 后端探测与离线模式。
 *
 * 后端只是加速层：没配置地址、探测失败、后端停机时，状态都不是 `online`，
 * 各个能力提供者据此退回现在的直连行为，页面不需要关心。
 */
export type BackendMeta = components['schemas']['Meta'];
export type BackendState = 'disabled' | 'checking' | 'online' | 'offline';

export const PROBE_TIMEOUT_MS = 3000;
/** 切回标签页时，距离上次探测不到这个时间就不重复探测 */
export const REPROBE_INTERVAL_MS = 60_000;

const stateRef = ref<BackendState>('disabled');
const metaRef = ref<BackendMeta | undefined>();
let lastProbeAt = 0;

export const backendState = readonly(stateRef);
export const backendMeta = readonly(metaRef);

/** 后端地址（不带结尾斜杠）；没配置时返回空串，表示关闭 */
let baseOverride: string | undefined;
/** 运行时指定后端地址（本机小程序的采集页由小程序告知，不依赖构建时的环境变量）。 */
export const setBackendBase = (url: string | undefined): void => {
  baseOverride = url;
};
export const backendBase = (): string => (baseOverride ?? backendBaseConfig()).trim().replace(/\/+$/, '');

export const isBackendOnline = (): boolean => stateRef.value === 'online';

export const backendUrl = (path: string): string => `${backendBase()}${path.startsWith('/') ? path : `/${path}`}`;

const isMeta = (value: unknown): value is BackendMeta => {
  const meta = value as Partial<BackendMeta> | null;
  return !!meta && typeof meta === 'object' && meta.name === 'eve-multitool' && meta.api === 'v1';
};

type FetchLike = (input: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** 探测一次；任何失败都只是把状态置为 offline，不抛错 */
export async function probeBackend(fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<BackendState> {
  if (!backendBase()) {
    stateRef.value = 'disabled';
    metaRef.value = undefined;
    return stateRef.value;
  }
  stateRef.value = 'checking';
  lastProbeAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetchImpl(backendUrl('/v1/meta'), { signal: controller.signal });
    const body = response.ok ? await response.json() : undefined;
    if (isMeta(body)) {
      metaRef.value = body;
      stateRef.value = 'online';
    } else {
      metaRef.value = undefined;
      stateRef.value = 'offline';
    }
  } catch {
    metaRef.value = undefined;
    stateRef.value = 'offline';
  } finally {
    clearTimeout(timer);
  }
  return stateRef.value;
}

/** 等正在进行的探测有结果；没在探测时马上返回 */
export const backendSettled = (): Promise<void> =>
  new Promise((resolve) => {
    if (stateRef.value !== 'checking') return resolve();
    const stop = watch(stateRef, (state) => {
      if (state !== 'checking') {
        stop();
        resolve();
      }
    });
  });

/** 启动时探测一次，之后每次回到标签页且距上次超过一分钟再探测 */
export function startBackendProbe(): void {
  if (!backendBase()) {
    return;
  }
  void probeBackend();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastProbeAt >= REPROBE_INTERVAL_MS) {
      void probeBackend();
    }
  });
}
