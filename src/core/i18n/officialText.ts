import { noteOfficialName } from '@/core/sde/officialNames';
import { englishNames } from '@/core/settings/englishNames';

type Names = Record<string, string>;

/** 原文 → key；按文案对象缓存，换了文案就重建 */
const indexes = new WeakMap<Names, Map<string, string>>();
const keyOf = (names: Names, own: string): string | undefined => {
  let index = indexes.get(names);
  if (!index) {
    index = new Map(Object.entries(names).map(([key, name]) => [name, key]));
    indexes.set(names, index);
  }
  return index.get(own);
};

/**
 * 文案里的官方名称：写成 `@.official:{'official.<key>'}`，名称本身放在核心文案的 `official` 里。
 * “重要名称”设为英文时换成英文名，并记下原文供悬停显示；句子的其余部分不变。
 */
export function officialText(own: string, locale: string, names: (locale: string) => Names | undefined): string {
  if (!englishNames.value || locale.startsWith('en')) return own;
  const mine = names(locale);
  const key = mine && keyOf(mine, own);
  const english = key && names('en-US')?.[key];
  if (!english) return own;
  noteOfficialName({ en: english, [locale.split('-')[0]!]: own });
  return english;
}
