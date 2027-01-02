import type { Localized } from '@/core/sde/types';
import type { SpaceKind, ViewSet, WormholeSkies } from '../../../../scripts/wormholeSkies.mjs';
import { HIGH, LOW, NULL, POCHVEN, THERA } from './classes';
import type { WormholeType } from './data';

/** 虫洞信息窗口里写的去向；`other` 是 13 级、席拉和流浪者虫洞，三种看起来一样 */
export const DESTINATIONS = [
  'c13',
  'c45',
  'c6',
  'high',
  'low',
  'null',
  'pochven',
  'other',
] as const;
export type Destination = (typeof DESTINATIONS)[number];

const CLASSES: Partial<Record<Destination, number[][]>> = {
  c13: [[1], [2], [3]],
  c45: [[4], [5]],
  c6: [[6]],
  other: [[13, THERA, 14, 15, 16, 17, 18]],
};
const SPACES: Record<SpaceKind, number> = { high: HIGH, low: LOW, null: NULL, pochven: POCHVEN };
/** 空间等级 → 去向 */
export const destinationOf = (id: number): Destination | undefined =>
  DESTINATIONS.find((to) => CLASSES[to]?.some((ids) => ids.includes(id))) ??
  (Object.keys(SPACES) as SpaceKind[]).find((kind) => SPACES[kind] === id);
/** 哪些去向的图在哪份文件里 */
export const setOf = (to: Destination): ViewSet =>
  to === 'null' ? 'null' : to in CLASSES ? 'space' : 'empire';

/** 光晕按能通过的最大舰船分四种颜色，和信息窗口里的四档一致 */
export const HALO_SIZES = ['small', 'medium', 'large', 'xl'] as const;
export type HaloSize = (typeof HALO_SIZES)[number];
/** 单次质量上限 → 光晕 */
export const haloSize = (jumpMass: number): HaloSize =>
  jumpMass <= 5_000_000
    ? 'small'
    : jumpMass <= 62_000_000
      ? 'medium'
      : jumpMass <= 410_000_000
        ? 'large'
        : 'xl';
/** 界面上的颜色：色相取自客户端光晕特效的 DiffuseColor，提亮到看得清 */
export const HALO_COLORS: Record<HaloSize, string> = {
  small: '#6aa8ff',
  medium: '#86dbe8',
  large: '#d3d6c4',
  xl: '#ee9a55',
};

/** 一张成品图，和它可能是哪里 */
export interface WormholeView {
  sky: string;
  /** 空间等级，用来查有哪些大小的虫洞 */
  classes: number[];
  /** 已知空间的星域；虫洞空间没有 */
  regions: { id: number; name: Localized }[];
}

export function viewsFor(to: Destination, skies: WormholeSkies): WormholeView[] {
  const classes = CLASSES[to];
  if (classes) {
    return classes.flatMap((ids) => {
      const sky = skies.classes[ids[0]!];
      return sky ? [{ sky, classes: ids, regions: [] }] : [];
    });
  }
  const kind = to as SpaceKind;
  const views = new Map<string, WormholeView>();
  for (const [id, name, sky, kinds] of skies.regions) {
    if (!kinds.includes(kind)) continue;
    const view = views.get(sky) ?? { sky, classes: [SPACES[kind]], regions: [] };
    view.regions.push({ id, name });
    views.set(sky, view);
  }
  return [...views.values()];
}

/** 等级 → 连着它的虫洞有哪些大小。K162 是另一侧，大小和原来的洞一样，所以来源也算 */
export function sizesByClass(types: readonly WormholeType[]): Map<number, Set<HaloSize>> {
  const sizes = new Map<number, Set<HaloSize>>();
  for (const { target, origins, jump } of types) {
    if (!jump) continue;
    for (const id of [target, ...origins]) {
      if (!id) continue;
      if (!sizes.has(id)) sizes.set(id, new Set());
      sizes.get(id)!.add(haloSize(jump));
    }
  }
  return sizes;
}

/** 互相难分的几张图：按成品图算出来的相似度，没有在游戏里逐个比过 */
const LOOKALIKES = [
  ['g09', 'a09'],
  ['m02', 'm03'],
  ['a16', 'a12', 'g11', 'a15', 'm09', 'a18', 'a17', 'm13', 'c08', 'c10', 'm15', 'c19'],
  ['c06', 'c07', 'c12'],
];
export const lookalikes = (sky: string): string[] =>
  (LOOKALIKES.find((group) => group.includes(sky)) ?? []).filter((other) => other !== sky);

export const TONES = [
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'blue',
  'purple',
  'grey',
] as const;
export type Tone = (typeof TONES)[number];

/** 色相上限 → 颜色；330 以上又是红 */
const HUES: [number, Tone][] = [
  [18, 'red'],
  [42, 'orange'],
  [70, 'yellow'],
  [160, 'green'],
  [200, 'cyan'],
  [255, 'blue'],
  [330, 'purple'],
  [360, 'red'],
];
/** 占到这么多才算主色；一张图可以有几种，免得筛颜色时漏掉对的那张 */
const TONE_SHARE = 0.18;

/** 图的主色：越亮的像素占得越多 */
export function mainTones(rgba: Uint8Array | Uint8ClampedArray, size: number): Set<Tone> {
  const shares = new Map<Tone, number>();
  let total = 0;
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      if (Math.hypot(x / size - 0.5, y / size - 0.5) > 0.42) continue;
      const at = (y * size + x) * 4;
      const [r, g, b] = [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!];
      const max = Math.max(r, g, b);
      const range = max - Math.min(r, g, b);
      let tone: Tone = 'grey';
      if (range > max * 0.2) {
        const turn =
          max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
        const hue = (60 * turn + 360) % 360;
        tone = HUES.find(([limit]) => hue < limit)![1];
      }
      shares.set(tone, (shares.get(tone) ?? 0) + max);
      total += max;
    }
  }
  return new Set(TONES.filter((tone) => (shares.get(tone) ?? 0) > total * TONE_SHARE));
}

/** 成品图、可以转着看的虫洞、对面的天空 */
export const VIEWS = ['picture', 'live', 'sky'] as const;
export type View = (typeof VIEWS)[number];

export interface IdentifyState {
  to: Destination;
  size?: HaloSize;
  tone?: Tone;
  sky?: string;
  view?: View;
}
const pick = <T extends string>(list: readonly T[], value: unknown): T | undefined =>
  list.find((item) => item === value);

/** 网址参数 → 筛选；认不出的值忽略 */
export const parseIdentify = (query: Record<string, unknown>): IdentifyState => ({
  to: pick(DESTINATIONS, query.to) ?? 'c13',
  size: pick(HALO_SIZES, query.size),
  tone: pick(TONES, query.tone),
  sky: typeof query.sky === 'string' ? query.sky : undefined,
  view: pick(VIEWS, query.view),
});
export const identifyQuery = ({
  to,
  size,
  tone,
  sky,
  view,
}: IdentifyState): Record<string, string> => ({
  ...(to === 'c13' ? {} : { to }),
  ...(size && { size }),
  ...(tone && { tone }),
  ...(sky && { sky }),
  ...(view && view !== 'picture' && { view }),
});

/** 核心区和光晕区在画面上的位置，都按画面高度算；`x`、`y` 是中心离画面中心多远 */
export interface ZoneShape {
  x: number;
  y: number;
  core: number;
  halo: number;
}
export type Zone = 'core' | 'halo';
/** 画面上的一点在哪个区；坐标原点在画面中心，按画面高度算 */
export function zoneAt(shape: ZoneShape, x: number, y: number): Zone | undefined {
  const distance = Math.hypot(x - shape.x, y - shape.y);
  return distance <= shape.core ? 'core' : distance <= shape.halo ? 'halo' : undefined;
}
