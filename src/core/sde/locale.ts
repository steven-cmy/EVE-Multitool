import { noteOfficialName } from './officialNames';
import type { Localized, SdeLang } from './types';

/** 从多语言对象里取一种语言，缺失时回退到 en，再回退到第一个有值的语言 */
const pick = (text: Localized | undefined, lang: string): string =>
  text ? (text[lang as SdeLang] ?? text.en ?? Object.values(text)[0] ?? '') : '';

/**
 * 取官方名称（物品、星系、分组、属性名等）。
 *
 * SDE 的每条记录都自带所有语言，所以切换语言不需要重新请求：
 * 组件里用 `computed(() => pickLocale(x.name, langStore.getNameLang()))`。
 * 语言一律用 `getNameLang()`：“重要名称”设为英文时它是 en，取过的英文名会记下来供悬停显示原文。
 */
export function pickLocale(text: Localized | undefined, lang: string): string {
  if (text && lang === 'en') noteOfficialName(text);
  return pick(text, lang);
}

/** 取官方说明、加成描述、单位等正文；语言用 `getShortLocale()`，不受“重要名称”影响 */
export const pickText = (text: Localized | undefined, lang: string): string => pick(text, lang);
