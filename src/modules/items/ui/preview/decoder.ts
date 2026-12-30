/** 主线程这边：把解码交给 Worker，一直用同一个 */
import { modelsBase } from '@/core/backend/models';
import type { SdeGraphic } from '@/core/sde/types';
import type { Ball } from '../../../../../scripts/model-preview/balls.mjs';
import type { ShowPlace } from '../../../../../scripts/model-preview/shows.mjs';
import type { Flare } from '../../../../../scripts/model-preview/flares.mjs';
import { type FileReport, report } from './downloads';
import type { BodyRecipe } from './body/bodyApi';
import type { SimpleRecipe } from './simple/SimpleModels';
import type {
  CloudVolume,
  EffectCloud,
  EventId,
  ModelRecipe,
  ModelSource,
  TurretData,
} from './modelApi';

export interface Chosen {
  look?: ModelSource['look'];
  /** 三级战略巡洋舰四个子系统位各用第几种外形 */
  parts?: number[];
  /** 打开的活动特效 */
  events?: EventId[];
}

export interface DecodeCalls {
  /** 要下载多少字节 */
  size: (model: ModelSource, chosen: Chosen) => Promise<number>;
  /** 要下载哪些文件，和决定贴图用多大的那几部分配方；不下载它们 */
  files: (
    model: ModelSource,
    chosen: Chosen,
  ) => Promise<{ files: string[]; recipe: Pick<ModelRecipe, 'areas' | 'decals' | 'pattern'> }>;
  /** 三级战略巡洋舰默认模型用的子系统外形 */
  parts: (model: ModelSource) => Promise<number[]>;
  model: (
    model: ModelSource,
    chosen: Chosen,
  ) => Promise<{ recipe: ModelRecipe; geometry: ArrayBuffer }>;
  /** 装在这艘船上的炮台 */
  turret: (
    model: ModelSource,
    ship: ModelSource,
    chosen: Chosen,
  ) => Promise<Pick<TurretData, 'recipe' | 'geometry'>>;
  /** 按按钮才放的特效 */
  show: (places: ShowPlace[]) => Promise<ModelRecipe['effects']>;
  /** 特效用的面片 */
  mesh: (path: string, index: number) => Promise<ArrayBuffer>;
  /** 沿路线走的光点 */
  spots: (path: string, index: number) => Promise<ArrayBuffer>;
  /** 体积云的浓度和温度 */
  cloud: (volumes: EffectCloud['volumes']) => Promise<CloudVolume>;
  /** 恒星、行星、卫星的配方；文件名都是 SDE graphics 里的 */
  body: (graphicFile?: string, heightFiles?: (string | undefined)[]) => Promise<BodyRecipe>;
  /** 恒星的镜头光晕 */
  flare: (graphicFile?: string) => Promise<Flare | undefined>;
  /** 星系内地图上的天体：一张贴图和几种颜色 */
  ball: (graphicFile?: string, patternFile?: string) => Promise<Ball>;
  /** 星系内地图上的空间站、星门、小行星；`roomy` 是内存够解码最大的那几个 */
  simple: (
    graphic: SdeGraphic,
    roomy: boolean,
  ) => Promise<{ recipe: SimpleRecipe; geometry: ArrayBuffer }>;
}

export interface DecodeRequest {
  id: number;
  /** 文件从哪里下载：Worker 里读不到运行时配置，由主线程告诉它 */
  base: string;
  name: keyof DecodeCalls;
  args: unknown[];
}

export interface DecodeReply {
  id: number;
  result?: unknown;
  error?: string;
}

interface Waiting {
  resolve: (result: never) => void;
  reject: (reason: Error) => void;
}

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, Waiting>();

function start(): Worker {
  const started = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
  started.onmessage = ({ data }: MessageEvent<DecodeReply | FileReport>) => {
    if ('part' in data) {
      report(data);
      return;
    }
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error === undefined) job?.resolve(data.result as never);
    else job?.reject(new Error(data.error));
  };
  // 解码库读不进来：在等的都算失败，下次重新开一个
  started.onerror = (event) => {
    const error = new Error(event.message || 'model worker failed');
    for (const job of waiting.values()) job.reject(error);
    waiting.clear();
    started.terminate();
    worker = undefined;
  };
  return started;
}

export const decode = <N extends keyof DecodeCalls>(
  name: N,
  ...args: Parameters<DecodeCalls[N]>
): ReturnType<DecodeCalls[N]> =>
  new Promise((resolve, reject) => {
    const id = ++last;
    waiting.set(id, { resolve, reject });
    worker ??= start();
    worker.postMessage({ id, base: modelsBase(), name, args } satisfies DecodeRequest);
  }) as ReturnType<DecodeCalls[N]>;
