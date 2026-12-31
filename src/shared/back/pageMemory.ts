import { nextTick, onScopeDispose, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { captureScroll, restoreScroll, watchScroll, type ScrollMark } from './scroll';

/**
 * 后退时回到点链接前的样子。每条浏览记录存一份：滚动位置，以及页面用 `keepOnBack` 登记的状态。
 * 离开一条记录时存下，后退、前进或刷新回到它时放回；点链接新打开的页面总是从默认状态开始。
 * 存在 sessionStorage，只在这个标签页有效。
 */
interface Entry {
  path: string;
  scroll: ScrollMark[];
  values: Record<string, unknown>;
}

interface Kept {
  key: string;
  state: Ref<unknown>;
}

const STORAGE_KEY = 'page-memory';
/** 最多记这么多条，再早的只恢复地址 */
const MAX_ENTRIES = 30;

const kept = new Set<Kept>();
let entries = new Map<number, Entry>();
/** 正在回到的那条记录；点链接新打开的页面没有 */
let returning: Entry | undefined;
let stopScroll: (() => void) | undefined;

const encode = (_key: string, value: unknown): unknown =>
  value instanceof Set ? { $set: [...value] } : value instanceof Map ? { $map: [...value] } : value;

const decode = (_key: string, value: unknown): unknown => {
  if (value && typeof value === 'object') {
    if ('$set' in value) return new Set(value.$set as unknown[]);
    if ('$map' in value) return new Map(value.$map as [unknown, unknown][]);
  }
  return value;
};

/** 存一份不会再跟着页面变的；JSON 里没有 undefined，包一层才留得住 */
const freeze = (value: unknown): unknown => JSON.stringify([value], encode);
const thaw = (value: unknown): unknown => {
  const list = JSON.parse(String(value), decode) as unknown[];
  return list[0] ?? undefined;
};

const read = (): Map<number, Entry> => {
  try {
    return new Map(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]') as [number, Entry][]);
  } catch {
    return new Map();
  }
};

const write = (): void => {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...entries]));
  } catch {
    // 存不下时只在刷新前有效
  }
};

/**
 * 后退回来时恢复这个状态。写在 `const x = ref(默认值)` 后面、用到它的 watch 前面。
 * `key` 全站不重复；跟着物品、角色走的把 ID 写进去。值要能转成 JSON（可以有 Set 和 Map）。
 * 返回值：读出这条记录存的值，不是后退回来的或没有存过时是 undefined；给会改这个状态的 watch 判断用。
 */
export function keepOnBack<T>(key: string, state: Ref<T>): () => T | undefined {
  const saved = (): T | undefined =>
    returning && key in returning.values ? (thaw(returning.values[key]) as T) : undefined;
  if (returning && key in returning.values) state.value = saved() as T;
  const item: Kept = { key, state: state as Ref<unknown> };
  kept.add(item);
  onScopeDispose(() => kept.delete(item));
  return saved;
}

/** 浏览器里的第几条记录（vue-router 写在 history.state 里） */
const positionNow = (): number => Number(window.history.state?.position ?? 0);

const capture = (path: string): Entry => ({
  path,
  scroll: captureScroll(),
  values: Object.fromEntries([...kept].map(({ key, state }) => [key, freeze(state.value)])),
});

/** 刷新，或从别的网站后退回来：接着用存过的；在地址栏里打开的不用 */
const reopened = (): boolean => {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return entry?.type === 'reload' || entry?.type === 'back_forward';
};

export function installPageMemory(router: Router): void {
  entries = read();
  let position: number | undefined;
  /** 浏览器的后退、前进要去的地址 */
  let popped: string | undefined;
  window.history.scrollRestoration = 'manual';
  watchScroll();
  router.options.history.listen((to) => (popped = to));

  const restore = (entry: Entry | undefined): void => {
    returning = entry;
    stopScroll?.();
    stopScroll = entry && restoreScroll(entry.scroll);
    if (!entry) return;
    // 还是同一个页面，只是地址变了：组件没有重建，等它按新地址更新完再放回
    const staying = [...kept];
    void nextTick(() => {
      if (returning !== entry) return;
      for (const item of staying) {
        if (kept.has(item) && item.key in entry.values) {
          item.state.value = thaw(entry.values[item.key]);
        }
      }
    });
  };

  router.afterEach((to, from, failure) => {
    if (failure) return;
    const back = popped === to.fullPath;
    popped = undefined;
    const next = positionNow();
    if (position === undefined) {
      position = next;
      const entry = reopened() ? entries.get(next) : undefined;
      if (!entry) for (const key of [...entries.keys()]) if (key >= next) entries.delete(key);
      restore(entry?.path === to.fullPath ? entry : undefined);
      return;
    }
    // 只是改写当前这条的地址（筛选、标签）
    if (next === position) {
      if (to.path !== from.path) restore(undefined);
      return;
    }
    // 这时页面还没有更新，存的是离开前的样子
    entries.set(position, capture(from.fullPath));
    if (!back) {
      for (const key of [...entries.keys()]) if (key >= next) entries.delete(key);
    }
    for (const key of [...entries.keys()].sort((a, b) => a - b)) {
      if (entries.size <= MAX_ENTRIES) break;
      entries.delete(key);
    }
    position = next;
    const entry = back ? entries.get(next) : undefined;
    restore(entry?.path === to.fullPath ? entry : undefined);
    write();
    // 点链接打开的新页面从顶上开始看
    if (!back && to.path !== from.path) void nextTick(() => window.scrollTo(0, 0));
  });

  window.addEventListener('pagehide', () => {
    if (position === undefined) return;
    entries.set(position, capture(router.currentRoute.value.fullPath));
    write();
  });
}
