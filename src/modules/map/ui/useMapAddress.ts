import { nextTick, onBeforeUnmount, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter, type LocationQueryRaw } from 'vue-router';

/** 从地址里取的：在哪一层、选中了什么、从哪里测距。着色、路线和 2D / 3D 不从这里取 */
export interface MapTarget {
  /** 在这个星系里面；没有时是星图 */
  inside?: number;
  select?: number;
  ref?: number;
  system?: number;
  landmark?: number;
  constellation?: number;
  region?: number;
  /** 地址里什么都没有，例如点了导航栏的“星图” */
  empty: boolean;
}

const KEYS = ['select', 'ref', 'system', 'landmark', 'constellation', 'region'] as const;

/**
 * 星图的地址和状态：状态变了写进地址；点了链接、后退、前进时才从地址取。
 * 进出星系和换星系各留一条浏览记录，其他改动不留。
 */
export function useMapAddress(options: {
  /** 按现在的状态，地址应该是什么 */
  now: () => { inside?: number; query: LocationQueryRaw };
  /** 点了链接、后退或前进 */
  open: (target: MapTarget) => void;
}): { write: () => void } {
  const route = useRoute();
  const router = useRouter();
  const insideOf = () => Number(route.params.inside) || undefined;
  let written = route.fullPath;
  let layer = insideOf();
  let busy = false;
  let again = false;
  let leaving = false;

  const write = (): void => {
    // 正要去别的页面：再写会把那次跳转取消掉
    if (leaving || router.currentRoute.value.name !== 'map') return;
    // 上一次还没写完就再写，会少一条浏览记录
    if (busy) {
      again = true;
      return;
    }
    const { inside, query } = options.now();
    const to = { name: 'map', params: inside ? { inside } : {}, query };
    const path = router.resolve(to).fullPath;
    if (path === written) return;
    const crossed = inside !== layer;
    written = path;
    layer = inside;
    busy = true;
    void router[crossed ? 'push' : 'replace'](to)
      .catch(() => undefined)
      .then(() => {
        busy = false;
        if (!again) return;
        again = false;
        write();
      });
  };

  watch(
    () => route.fullPath,
    (path) => {
      if (route.name !== 'map' || path === written) return;
      written = path;
      layer = insideOf();
      const picked = Object.fromEntries(
        KEYS.map((key) => [key, Number(route.query[key]) || undefined]),
      );
      const empty = !layer && !Object.keys(route.query).length;
      options.open({ ...picked, inside: layer, empty });
      // 等这次改动引起的其他变化（例如换标签）都定下来
      void nextTick(write);
    },
    { flush: 'sync' },
  );

  onBeforeRouteLeave(() => {
    leaving = true;
  });
  // 跳转没有成功的，留在这里接着写
  onBeforeUnmount(router.afterEach(() => (leaving = false)));

  return { write };
}
