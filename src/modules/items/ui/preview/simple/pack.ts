/**
 * 打包好的模型，见 scripts/map-models/build.mjs：比客户端的原文件小得多，也不用下载解码器。
 * 没有这份数据的部署（GitHub Pages、没跑过打包的）走原来的低精度模型。
 */
import type { DungeonPackIndex, MapPackIndex } from '../../../../../../scripts/map-models/build.mjs';
import { splitFile } from '../../../../../../scripts/map-models/container.mjs';
import { receive, report } from '../downloads';
import { request } from '../source';

// 注意用 BASE_URL：GitHub Pages 部署在子路径下
const urlOf = (name: string) => `${import.meta.env.BASE_URL}map-models/${name}`;

/** 打包好的一个文件的地址 */
export const packUrl = (name: string): string => urlOf(`files/${name}`);

let index: Promise<MapPackIndex | undefined> | undefined;

/** 只读一次；没有时是 undefined */
export function loadMapPack(): Promise<MapPackIndex | undefined> {
  index ??= fetch(urlOf('index.json')).then(
    async (response) => {
      if (!response.ok) return undefined;
      // 开发服务器没有这个文件时返回的是首页
      const found = (await response.json().catch(() => undefined)) as MapPackIndex | undefined;
      return found?.hulls && found.looks && found.balls && found.stations ? found : undefined;
    },
    () => {
      // 断网：下次再试
      index = undefined;
      return undefined;
    },
  );
  return index;
}

let dungeons: Promise<MapPackIndex | undefined> | undefined;

/** 副本地图用的：星系内地图的那一份，加上只有副本里有的。后一份没有时，少的用低精度的 */
export function loadDungeonPack(): Promise<MapPackIndex | undefined> {
  dungeons ??= (async () => {
    const pack = await loadMapPack();
    if (!pack) {
      dungeons = undefined;
      return undefined;
    }
    try {
      const response = await fetch(urlOf('dungeons.json'));
      if (!response.ok) return pack;
      const more = (await response.json().catch(() => undefined)) as DungeonPackIndex | undefined;
      if (!more?.hulls || !more.looks) return pack;
      return {
        ...pack,
        hulls: { ...pack.hulls, ...more.hulls },
        looks: { ...pack.looks, ...more.looks },
      };
    } catch {
      // 断网：下次再试
      dungeons = undefined;
      return pack;
    }
  })();
  return dungeons;
}

const unzip = async (body: Uint8Array): Promise<Uint8Array> => {
  const stream = new Blob([body as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

/** @param shown 下载进度里写的名字 */
export async function loadPackBytes(
  name: string,
  shown: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const file = { id: name, name: shown, packed: 0 };
  try {
    const response = await request(packUrl(name), signal);
    file.packed = Number(response.headers.get('content-length')) || 0;
    report({ ...file, state: 'start', part: 0 });
    const body = await receive(response, file, report, file.packed || undefined);
    report({ ...file, state: 'done', part: 1 });
    return await unzip(body);
  } catch (error) {
    report({ ...file, state: 'failed', part: 0 });
    throw error;
  }
}

/** 头和几段二进制，见 container.mjs */
export const loadPackFile = async <T>(
  name: string,
  shown: string,
  signal: AbortSignal,
): Promise<{ head: T; parts: Uint8Array<ArrayBuffer>[] }> =>
  splitFile<T>(await loadPackBytes(name, shown, signal));
