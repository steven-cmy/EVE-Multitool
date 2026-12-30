/** 在后台把小模型和小贴图下载到浏览器缓存里；读完就丢掉，不解压也不解析 */
import type { MapPackIndex } from '../../../../../../scripts/map-models/build.mjs';
import { firstUrls, inPack, keyOf, type Look } from './files';
import type { ModelQuality } from './quality';

export interface PreloadJob {
  key: string;
  /** 要读的地址，和读模型时的逐字相同 */
  files: () => Promise<string[]>;
}

/** 连着这么多个没取成就停下 */
const MOST_FAILURES = 3;

/** 这次打开页面以来取过的地址 */
const fetched = new Set<string>();

/**
 * 一件一件下载，返回停止的函数
 * @param options.idle 开始每个文件之前等它：正在看的东西先下
 */
export function preloadFiles(
  jobs: readonly PreloadJob[],
  options: { parallel?: number; idle?: () => Promise<void> } = {},
): () => void {
  const { parallel = 2, idle } = options;
  const abort = new AbortController();
  const { signal } = abort;
  /** 不再开始新的，进行中的让它下完 */
  let over = false;
  let failures = 0;
  const failed = () => {
    if (++failures >= MOST_FAILURES) over = true;
  };
  const taken = new Set<string>();

  async function* queue(): AsyncGenerator<string> {
    for (const { files } of jobs) {
      if (over || signal.aborted) return;
      let urls: string[] = [];
      try {
        urls = await files();
      } catch {
        failed();
      }
      for (const url of urls) {
        if (fetched.has(url) || taken.has(url)) continue;
        taken.add(url);
        yield url;
      }
    }
  }
  const rest = queue();

  const work = async () => {
    for (;;) {
      await idle?.();
      if (over || signal.aborted) return;
      const { value: url } = await rest.next();
      // 算地址的时候可能停了，或者又有正在看的要下
      await idle?.();
      if (!url || over || signal.aborted) return;
      try {
        const response = await fetch(url, { signal, priority: 'low' });
        if (response.status === 429 || response.status === 503) over = true;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        await response.arrayBuffer();
        fetched.add(url);
        failures = 0;
      } catch {
        if (!signal.aborted) failed();
      }
    }
  };
  for (let i = 0; i < parallel; i++) void work();
  return () => abort.abort();
}

/** 用打包好的数据排后台下载 */
export const createPreloader = (pack: MapPackIndex) => ({
  /** 每座空间站自己的外观；和物品类型相同的不写 */
  lookOfStation: (id: number): number | undefined => pack.stations.looks[id],
  /** 几个模型合起来是哪一款；没有打包数据的是 undefined */
  keyOf: (parts: readonly Look[]): string | undefined =>
    parts.length > 0 && parts.every((part) => inPack(pack, part))
      ? [...new Set(parts.map(keyOf))].sort().join()
      : undefined,
  start: (
    items: readonly { key: string; parts: readonly Look[] }[],
    quality: ModelQuality,
    idle: () => Promise<void>,
  ): (() => void) =>
    preloadFiles(
      items.map(({ key, parts }) => ({
        key,
        files: async () =>
          (await Promise.all(parts.map((part) => firstUrls(pack, quality, part)))).flat(),
      })),
      { idle },
    ),
});
export type Preloader = ReturnType<typeof createPreloader>;
