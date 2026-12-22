import { reactive, shallowRef } from 'vue';
import { SOURCES, type SourceKey, type SourceStatus, type SourceValues } from '../domain/sources';

/**
 * 按需加载星图数据源：同一个源同时只有一个在飞的请求，成功后的值留在 `values` 里，
 * 失败记在 `status`，不抛错（公开数据取不到时保持无色，不影响其它功能）。
 */
export function useSources() {
  const values = shallowRef<Partial<SourceValues>>({});
  const status = reactive<Partial<Record<SourceKey, SourceStatus>>>({});
  const inflight = new Map<SourceKey, Promise<void>>();

  const load = (key: SourceKey): Promise<void> => {
    const running = inflight.get(key);
    if (running) return running;
    status[key] = 'loading';
    const task = (SOURCES[key]() as Promise<SourceValues[typeof key]>)
      .then((value) => {
        values.value = { ...values.value, [key]: value };
        status[key] = 'ready';
      })
      .catch(() => {
        status[key] = 'failed';
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, task);
    return task;
  };

  /** 每次调用都会再走一遍源自己的缓存，所以缓存过期后重新进来的调用会刷新数据 */
  const ensure = (keys: readonly SourceKey[] = []) =>
    Promise.all(keys.map(load)).then(() => undefined);

  return { values, status, ensure };
}
