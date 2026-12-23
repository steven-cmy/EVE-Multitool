/**
 * 图标预取：提前把一批图标地址交给浏览器去下载（和页面里的 <img> 走同一份 HTTP 缓存），
 * 打开分组时就不会看到图标逐个加载。数量和并发都有上限，同一地址只取一次；
 * 省流量模式（Save-Data）下不预取。
 */
const MAX_PER_CALL = 48;
const CONCURRENCY = 6;
const MAX_REMEMBERED = 2000;

const requested = new Set<string>();
const queue: string[] = [];
let active = 0;

const saveData = (): boolean =>
  typeof navigator !== 'undefined' &&
  Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

const pump = (): void => {
  while (active < CONCURRENCY && queue.length > 0) {
    const url = queue.shift()!;
    active += 1;
    const image = new Image();
    const done = () => {
      active -= 1;
      pump();
    };
    image.onload = done;
    image.onerror = done;
    image.decoding = 'async';
    image.src = url;
  }
};

export const prefetchImages = (urls: (string | undefined)[]): void => {
  if (typeof Image === 'undefined' || saveData()) return;
  let added = 0;
  for (const url of urls) {
    if (!url || requested.has(url)) continue;
    if (added >= MAX_PER_CALL) break;
    if (requested.size >= MAX_REMEMBERED) requested.clear();
    requested.add(url);
    queue.push(url);
    added += 1;
  }
  pump();
};
