/** 估价取价方式：最优单价，或最优 5% 数量的加权平均价（口径见 `api/market/stats.ts`） */
export const PRICE_METHODS = ['best', 'fivePercent'] as const;
export type PriceMethod = (typeof PRICE_METHODS)[number];
export const DEFAULT_PRICE_METHOD: PriceMethod = 'best';
export const isPriceMethod = (value: unknown): value is PriceMethod =>
  typeof value === 'string' && (PRICE_METHODS as readonly string[]).includes(value);

/** 字体大小五档：key 写入 html[data-font-size]，系数乘在基准根字号上 */
export const FONT_SIZES = ['smallest', 'smaller', 'normal', 'larger', 'largest'] as const;
export type FontSize = (typeof FONT_SIZES)[number];

export const DEFAULT_FONT_SIZE: FontSize = 'normal';
/** 标准档的根字号（px），所有 rem 字号和 Naive 控件尺寸都由它换算 */
export const BASE_ROOT_PX = 14;

export const FONT_SCALE: Record<FontSize, number> = {
  smallest: 0.8,
  smaller: 0.9,
  normal: 1,
  larger: 1.15,
  largest: 1.3,
};

export const isFontSize = (value: unknown): value is FontSize =>
  typeof value === 'string' && (FONT_SIZES as readonly string[]).includes(value);

export const rootPx = (size: FontSize): number => +(BASE_ROOT_PX * FONT_SCALE[size]).toFixed(2);

/** 总设置：语言留空表示跟随浏览器语言 */
export interface AppSettings {
  version: 1;
  locale: string | null;
  fontSize: FontSize;
  priceMethod: PriceMethod;
  /** 用户关掉的可选模块（工具）的 id；刷新页面后生效 */
  disabledModules: string[];
}

export const SETTINGS_KEY = 'eve-multitool-settings';
/** 迁移用的旧 key（读取后写入新结构并删除） */
export const LEGACY_LOCALE_KEY = 'locale';
export const LEGACY_PRICE_METHOD_KEY = 'market-price-method';

export const defaultSettings = (): AppSettings => ({
  version: 1,
  locale: null,
  fontSize: DEFAULT_FONT_SIZE,
  priceMethod: DEFAULT_PRICE_METHOD,
  disabledModules: [],
});

const normalize = (raw: unknown): AppSettings => {
  const out = defaultSettings();
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    if (typeof r.locale === 'string' && r.locale) out.locale = r.locale;
    if (isFontSize(r.fontSize)) out.fontSize = r.fontSize;
    if (isPriceMethod(r.priceMethod)) out.priceMethod = r.priceMethod;
    if (Array.isArray(r.disabledModules)) {
      out.disabledModules = r.disabledModules.filter((id): id is string => typeof id === 'string');
    }
  }
  return out;
};

/** 读取总设置；新结构不存在时从旧 key 迁入，迁完删掉旧 key。存储不可用时返回默认值 */
export const loadSettings = (): AppSettings => {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      try {
        return normalize(JSON.parse(raw));
      } catch {
        // 内容损坏：当作没有，从旧 key 或默认值重建
      }
    }
    const legacyLocale = localStorage.getItem(LEGACY_LOCALE_KEY);
    const legacyMethod = localStorage.getItem(LEGACY_PRICE_METHOD_KEY);
    const migrated = normalize({ locale: legacyLocale, priceMethod: legacyMethod });
    saveSettings(migrated);
    if (localStorage.getItem(SETTINGS_KEY)) {
      localStorage.removeItem(LEGACY_LOCALE_KEY);
      localStorage.removeItem(LEGACY_PRICE_METHOD_KEY);
    }
    return migrated;
  } catch {
    return defaultSettings();
  }
};

export const saveSettings = (settings: AppSettings): void => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 忽略配额/隐私模式错误
  }
};

/** 把字号档位应用到页面根节点 */
export const applyFontSize = (size: FontSize): void => {
  const html = document.documentElement;
  html.dataset.fontSize = size;
  html.style.fontSize = `${rootPx(size)}px`;
};

/** 只改动部分字段并保存；返回新的完整设置 */
export const patchSettings = (patch: Partial<Omit<AppSettings, 'version'>>): AppSettings => {
  const next = normalize({ ...loadSettings(), ...patch });
  saveSettings(next);
  return next;
};
