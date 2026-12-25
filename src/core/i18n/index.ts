import { loadSettings } from '@/core/settings/settings';
import { officialText } from './officialText';
import { createI18n, type LocaleMessages, type VueMessageType } from 'vue-i18n';

export const DEFAULT_LOCALE = 'en-US';

/**
 * 语言包按语言懒加载：每种语言一份“核心”文案（本目录 `<语言>.json`）加上各模块自己的文案
 * （`modules/<模块>/i18n/<语言>.json`），只有用到的语言才会下载，启动时最多下载当前语言和英文回退两份。
 * 模块文案之间会互相引用 key，所以同一种语言的所有分片一起加载，不按模块再拆。
 * 这里按文件名收集模块分片，只是数据，不引用模块的代码。
 */
type Loader = () => Promise<{ default: LocaleMessages<VueMessageType> }>;
const coreFiles = import.meta.glob<{ default: LocaleMessages<VueMessageType> }>('./*.json');
const moduleFiles = import.meta.glob<{ default: LocaleMessages<VueMessageType> }>(
  '../../modules/*/i18n/*.json',
);

const localeOf = (path: string) => /([^/]+)\.json$/.exec(path)![1]!;

const loaders = new Map<string, Loader[]>();
for (const [path, loader] of [...Object.entries(coreFiles), ...Object.entries(moduleFiles)]) {
  const locale = localeOf(path);
  loaders.set(locale, [...(loaders.get(locale) ?? []), loader as Loader]);
}

/** 支持的语言（按文件名得出，不用先下载文案） */
export const supportedLocales: string[] = Object.keys(coreFiles).map(localeOf).sort();

/** 语言选单里显示的名字：每种语言自己的名字，必须和各 `languageName` 一致（有测试对照） */
export const languageNames: Record<string, string> = {
  'de-DE': 'Deutsch',
  'en-US': 'English',
  'es-ES': 'Español',
  'fr-FR': 'Français',
  'ja-JP': '日本語',
  'ko-KR': '한국어',
  'ru-RU': 'Русский',
  'zh-CN': '中文',
};

const short = (locale: string) => locale.split('-')[0];

const getLocale = (): string => {
  const storedLocale = loadSettings().locale;
  if (storedLocale && supportedLocales.includes(storedLocale)) return storedLocale;
  if (supportedLocales.includes(navigator.language)) return navigator.language;

  // 完整代码对不上时，按语言前缀找（例如 zh-TW → zh-CN）
  const shortLang = short(navigator.language);
  const matchingLocale = supportedLocales.find((key) => short(key) === shortLang);
  if (matchingLocale) return matchingLocale;

  return DEFAULT_LOCALE;
};

const officialNames = (locale: string) =>
  (i18n.global.getLocaleMessage(locale) as { official?: Record<string, string> }).official;

const i18n = createI18n({
  legacy: false,
  locale: getLocale(),
  fallbackLocale: DEFAULT_LOCALE,
  messages: {} as Record<string, LocaleMessages<VueMessageType>>,
  globalInjection: true,
  modifiers: {
    official: (value: unknown): string => officialText(String(value), i18n.global.locale.value, officialNames),
  },
});

const loading = new Map<string, Promise<void>>();

/** 确保某种语言的文案已载入（重复调用只下载一次；失败不缓存，下次再试） */
export const ensureLocale = (locale: string): Promise<void> => {
  let pending = loading.get(locale);
  if (!pending) {
    const parts = loaders.get(locale);
    if (!parts) return Promise.reject(new Error(`unsupported locale: ${locale}`));
    pending = Promise.all(parts.map((load) => load()))
      .then((files) => {
        const merged: Record<string, unknown> = {};
        for (const file of files) Object.assign(merged, file.default);
        i18n.global.setLocaleMessage(locale, merged as LocaleMessages<VueMessageType>);
      })
      .catch((error) => {
        loading.delete(locale);
        throw error;
      });
    loading.set(locale, pending);
  }
  return pending;
};

/** 启动时调用：载入当前语言和英文回退，之后再挂载界面，避免先显示 key */
export const prepareI18n = async (): Promise<void> => {
  const current = i18n.global.locale.value;
  await Promise.all([ensureLocale(DEFAULT_LOCALE), ensureLocale(current)]);
};

// 单元测试里保持原来的同步体验：测试环境下把所有语言一次载入完再继续（生产构建里这一段会被整体删掉）
if (import.meta.env.MODE === 'test') {
  await Promise.all(supportedLocales.map(ensureLocale));
}

export default i18n;
