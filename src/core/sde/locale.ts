import type { Localized, SdeLang } from './types';

/**
 * 从多语言对象里取当前语言，缺失时回退到 en，再回退到第一个有值的语言。
 *
 * SDE 的每条记录都自带所有语言，所以切换语言不需要重新请求：
 * 组件里用 `computed(() => pickLocale(x.name, langStore.getShortLocale()))`。
 */
export function pickLocale(text: Localized | undefined, lang: string): string {
  if (!text) {
    return '';
  }
  return text[lang as SdeLang] ?? text.en ?? Object.values(text)[0] ?? '';
}
