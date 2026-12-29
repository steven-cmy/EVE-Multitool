/** 星系内地图上模型的画质（纯函数）。每一项管什么见 items 的 ModelQuality */
import type { ModelQuality } from '@/modules/items';

export const PRESETS = {
  low: {
    detail: 'mid',
    textures: 'small',
    lights: false,
    particles: false,
    motion: false,
    boards: false,
    extras: false,
  },
  medium: {
    detail: 'high',
    textures: 'medium',
    lights: true,
    particles: true,
    motion: true,
    boards: false,
    extras: false,
  },
  high: {
    detail: 'high',
    textures: 'large',
    lights: true,
    particles: true,
    motion: true,
    boards: true,
    extras: true,
  },
} as const satisfies Record<string, ModelQuality>;
export type Preset = keyof typeof PRESETS;
export const PRESET_NAMES = Object.keys(PRESETS) as Preset[];

/** 能选的值，按界面上的顺序 */
export const CHOICES = {
  detail: ['mid', 'high'],
  textures: ['small', 'medium', 'large'],
} as const;
export const SWITCHES = ['lights', 'particles', 'motion', 'boards', 'extras'] as const;
const ITEMS = [...(Object.keys(CHOICES) as (keyof typeof CHOICES)[]), ...SWITCHES];

/** 每一项都相同才是那一档；都不是就是自定义 */
export const presetOf = (quality: ModelQuality): Preset | undefined =>
  PRESET_NAMES.find((name) => ITEMS.every((item) => PRESETS[name][item] === quality[item]));

export interface SavedQuality {
  items: ModelQuality;
  /** 用户自己选过，不再自动改 */
  chosen: boolean;
  /** 画得慢，自动换成了“低” */
  slow: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** 不认识的项目用“中”的值 */
export function readQuality(text: string | null): SavedQuality {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? '');
  } catch {
    saved = undefined;
  }
  const { items, chosen, slow } = isObject(saved) ? saved : {};
  const own = isObject(items) ? items : {};
  const known = ITEMS.filter((item) =>
    item in CHOICES
      ? (CHOICES[item as keyof typeof CHOICES] as readonly unknown[]).includes(own[item])
      : typeof own[item] === 'boolean',
  );
  return {
    items: { ...PRESETS.medium, ...Object.fromEntries(known.map((item) => [item, own[item]])) },
    chosen: chosen === true,
    slow: slow === true,
  };
}

/** 用户选的 */
export const chooseQuality = (items: ModelQuality): SavedQuality => ({
  items: { ...items },
  chosen: true,
  slow: false,
});
export const slowQuality = (): SavedQuality => ({
  items: { ...PRESETS.low },
  chosen: false,
  slow: true,
});
/** 只在用户没选过，并且现在是“中”的时候量 */
export const mayLower = ({ items, chosen }: SavedQuality): boolean =>
  !chosen && presetOf(items) === 'medium';

/** 开头这么多个不算：那时在编译着色器和上传贴图 */
const SKIP = 30;
const GROUP = 60;
/** 每秒不到 20 帧，拖动时已经明显卡；省电模式的 30 赫兹屏幕也只有 33 毫秒 */
const SLOW_MS = 50;

/** 从每次重画用的时间看画得慢不慢：连续两组的中位数都超过才算 */
export class SlowWatch {
  private skip = SKIP;
  private group: number[] = [];
  private slow = 0;

  /** 开始重画，或者有新的模型、贴图换上来 */
  restart(): void {
    this.skip = SKIP;
    this.group = [];
  }

  /** 丢掉没量完的这一组 */
  drop(): void {
    this.group = [];
  }

  /** @returns 该降档了 */
  add(ms: number): boolean {
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.group.push(ms);
    if (this.group.length < GROUP) return false;
    const sorted = this.group.sort((a, b) => a - b);
    const median = (sorted[GROUP / 2 - 1]! + sorted[GROUP / 2]!) / 2;
    this.slow = median > SLOW_MS ? this.slow + 1 : 0;
    this.group = [];
    return this.slow >= 2;
  }
}
