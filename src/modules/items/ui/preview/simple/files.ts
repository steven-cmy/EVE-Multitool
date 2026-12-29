/** 地图上的一种模型第一次画要哪些文件；画的和后台先下载的用同一份，地址才对得上缓存 */
import { getSdeRecord } from '@/core/sde/queries';
import type { MapPackIndex } from '../../../../../../scripts/map-models/build.mjs';
import { type Ball, ballFile } from '../../../../../../scripts/model-preview/balls.mjs';
import { source } from '../clientFiles';
import { packUrl } from './pack';
import { FIRST_TEXTURE, filesFor, type ModelQuality } from './quality';

/** 哪种模型；`ball` 见 SimplePart */
export interface Look {
  graphicID: number;
  ball?: { pattern?: number };
}

/** 只认配方和花纹，画质另算 */
export const keyOf = ({ graphicID, ball }: Look): string =>
  ball ? `${graphicID}+${ball.pattern}` : String(graphicID);

export const graphicOf = async (graphicID: number) => {
  const graphic = await getSdeRecord('graphics', graphicID);
  if (!graphic) throw new Error(`no such graphic: ${graphicID}`);
  return graphic;
};

/** 打包的天体，补上花纹 */
export async function fullBall(
  packed: MapPackIndex['balls'][number],
  pattern: number | undefined,
): Promise<Ball> {
  const map = packed.map ?? ballFile((await graphicOf(pattern ?? 0)).graphicFile);
  if (!map) throw new Error(`no pattern: ${pattern}`);
  return { ...packed, map };
}
export const ballTextures = ({ map, ramp }: Ball): string[] => [map, ...(ramp ? [ramp] : [])];

/** 打包好的里面有没有 */
export const inPack = (pack: MapPackIndex, { graphicID, ball }: Look): boolean =>
  ball ? !!pack.balls[graphicID] : !!pack.hulls[pack.looks[graphicID]?.hull ?? ''];

/** 第一次画它要下载的地址 */
export async function firstUrls(
  pack: MapPackIndex,
  quality: ModelQuality,
  { graphicID, ball }: Look,
): Promise<string[]> {
  let files: string[] = [];
  if (ball) {
    const full = await fullBall(pack.balls[graphicID]!, ball.pattern);
    files = ballTextures(full).map((path) => `${path}@${FIRST_TEXTURE}`);
  } else {
    const look = pack.looks[graphicID]!;
    files = filesFor(quality, look, pack.hulls[look.hull]!, 0, false);
  }
  const urls = await Promise.all(
    files.map((file) => {
      const [path, size] = file.split('@');
      return size ? source.urlOf(path!, Number(size)) : packUrl(file);
    }),
  );
  return urls.filter((url) => url !== undefined);
}
