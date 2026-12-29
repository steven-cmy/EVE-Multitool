/** 预览的显示选项，记在本机。第一次打开时都是关的，船是静止的；只有星门是启动的 */
import { reactive, watch } from 'vue';
import type { Flight, ScenePart } from './ModelScene';

export const OPTIONS_KEY = 'model-preview-options';
export const PARTS: ScenePart[] = ['killmark', 'corporation', 'alliance', 'sky'];
export const FLIGHTS: Flight[] = ['docked', 'still', 'moving', 'warp'];

export interface PreviewOptions {
  shown: Record<ScenePart, boolean>;
  /** 击杀标记的数量；没有这艘船的击杀数据，默认让三种图标都看得到 */
  kills: number | null;
  /** 跃迁不记：每次打开都不在跃迁中 */
  flight: Exclude<Flight, 'warp'>;
  /** 换过的天空盒的路径；空的是这艘船默认的 */
  sky: string;
  /** 星门启动了没有 */
  gate: boolean;
}

const read = (): PreviewOptions => {
  let saved: {
    shown?: Record<string, unknown>;
    kills?: unknown;
    flight?: unknown;
    sky?: unknown;
    gate?: unknown;
  } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null');
  } catch {
    // 存储不可用或内容坏了：用默认值
  }
  const kills = saved?.kills;
  const { flight, sky } = saved ?? {};
  return {
    flight: flight === 'docked' || flight === 'moving' ? flight : 'still',
    sky: typeof sky === 'string' ? sky : '',
    gate: saved?.gate !== false,
    shown: Object.fromEntries(
      PARTS.map((part) => [part, saved?.shown?.[part] === true]),
    ) as PreviewOptions['shown'],
    kills:
      Number.isInteger(kills) && Number(kills) >= 0 && Number(kills) <= 999 ? Number(kills) : 123,
  };
};

export const usePreviewOptions = (): PreviewOptions => {
  const options = reactive(read());
  watch(options, (value) => {
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(value));
    } catch {
      // 存储不可用时只在这一页有效
    }
  });
  return options;
};
