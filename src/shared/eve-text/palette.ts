import { MOTD_PINK } from './uses';

/** 客户端给各种链接上的颜色（抽查公开介绍；军团广告是推断） */
export const LINK_COLORS = {
  item: '#ffd98d00',
  url: '#ffffe400',
  channel: '#ff6868e1',
  shared: '#ff00a99d',
  help: '#ff94ccff',
  ad: '#fff7931e',
};

/** 游戏舰船特性部分的颜色（截图取色）；装备名用正文色 */
export const TRAIT_COLORS = {
  value: '#ffc3e9ff',
  heading: '#ff4c8cb0',
  note: '#ff808080',
  description: '#ff999999',
};

/** 色板。名字在核心文案的 `eveText.color` 里；颜色都是 `#aarrggbb` */
export interface Swatch {
  name: string;
  color: string;
}

const group = (id: string, colors: Record<string, string>) => ({
  id,
  colors: Object.entries(colors).map(([name, color]): Swatch => ({ name, color })),
});

export const PALETTE = [
  // 游戏编辑器自带的 16 个，排成同样的 4×4（截图取色）
  group('game', {
    white: '#ffffffff',
    lightGray: '#ffb2b2b2',
    darkGray: '#ff4c4c4c',
    black: '#ff000000',
    yellow: '#ffffff00',
    green: '#ff00ff00',
    red: '#ffff0000',
    blue: '#ff0000ff',
    darkYellow: '#ff7f7f00',
    darkGreen: '#ff007f00',
    darkRed: '#ff7f0000',
    darkBlue: '#ff00007f',
    purple: '#ff7f007f',
    cyan: '#ff00ffff',
    magenta: '#ffff00ff',
    skyBlue: '#ff007fff',
  }),
  group('link', {
    body: '#bfffffff',
    ...LINK_COLORS,
  }),
  // 舰船特性页（截图取色）；装备名和正文同色，不重复列
  group('traits', TRAIT_COLORS),
  group('system', { system: MOTD_PINK }),
];

export const URL_COLOR = LINK_COLORS.url;

/** `#aarrggbb` 拆成网页颜色和不透明度（0 到 1） */
export const splitColor = (color: string) => ({
  rgb: `#${color.slice(3)}`,
  alpha: parseInt(color.slice(1, 3), 16) / 255,
});

export const joinColor = (rgb: string, alpha: number): string =>
  `#${Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, '0')}${rgb.slice(1).toLowerCase()}`;

export const cssColor = (color: string): string => `#${color.slice(3)}${color.slice(1, 3)}`;

const RECENT_KEY = 'eve-text.recent-colors';
const RECENT_LIMIT = 8;

export const recentColors = (): string[] => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value)
      ? value.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{8}$/.test(c))
      : [];
  } catch {
    return [];
  }
};

export const rememberColor = (color: string): string[] => {
  const next = [color, ...recentColors().filter((c) => c !== color)].slice(0, RECENT_LIMIT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // 存不下就只在这次用
  }
  return next;
};
