/** 星系内地图和 3D 预览的画质（纯函数）。两边用同一套档位，各记各的 */
export interface ModelQuality {
  /** 地图上是模型的精细度；预览里是按屏幕的几倍像素画 */
  detail: 'mid' | 'high';
  textures: 'small' | 'medium' | 'large';
  lights: boolean;
  /** 光束、飞船灯流；预览里还有烟、雪和火花 */
  particles: boolean;
  motion: boolean;
  /** 信息牌和海报；只有地图有 */
  boards: boolean;
  /** 泛光；地图上还有光雾和空间站光片 */
  extras: boolean;
}

/** 星门全息投影（信息牌和海报）在画面上的半径（实际像素）到了这么多才显示，50 像素时仍显示；星系内地图和 3D 预览共用 */
export const BOARDS_FROM = 50;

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
  /** 画得慢，自动降了一档 */
  slow: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** 没动过设置时用哪一档；画得慢就换成下一档，只换一次 */
export type FirstPreset = Exclude<Preset, 'low'>;
const LOWER = { medium: 'low', high: 'medium' } as const;

/** 不认识的项目用 `first` 的值 */
export function readQuality(text: string | null, first: FirstPreset): SavedQuality {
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
    items: { ...PRESETS[first], ...Object.fromEntries(known.map((item) => [item, own[item]])) },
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
export const slowQuality = (first: FirstPreset): SavedQuality => ({
  items: { ...PRESETS[LOWER[first]] },
  chosen: false,
  slow: true,
});
/** 只在用户没选过，并且还是一开始那一档的时候量 */
export const mayLower = ({ items, chosen }: SavedQuality, first: FirstPreset): boolean =>
  !chosen && presetOf(items) === first;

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
