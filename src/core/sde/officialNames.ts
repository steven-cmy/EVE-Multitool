import type { Localized, SdeLang } from './types';

/**
 * 已经以英文显示过的官方名称 → 它的各语言写法。
 *
 * “重要名称”设为英文时，悬停提示（`shared/names/OriginalNameTip.vue`）靠它从页面文字反查原文，
 * 所以各处只要用 `pickLocale` 取名称，不必自己加提示。
 * 记录与开关无关：有些数据按语言缓存，打开开关时不会再取一次名称。
 */
const known = new Map<string, Localized[]>();

/** 名称再长也不会超过这个长度；更长的是说明文字，不记 */
const MAX_NAME_LENGTH = 120;

const sameNames = (a: Localized, b: Localized): boolean =>
  a === b || [...Object.keys(a), ...Object.keys(b)].every((lang) => a[lang as SdeLang] === b[lang as SdeLang]);

/** 记下一个官方名称；拼出来的名称（例如行星名）也可以直接记 */
export function noteOfficialName(names: Localized): void {
  const english = names.en?.trim();
  if (!english || english.length > MAX_NAME_LENGTH) return;
  const entries = known.get(english);
  if (!entries) known.set(english, [names]);
  else if (!entries.some((entry) => sameNames(entry, names))) entries.push(names);
}

/** 英文名在某种语言下的写法；和英文相同或没有译名时为空。不同的东西英文同名时会有多个 */
export function originalNames(english: string, lang: string): string[] {
  const names = (known.get(english) ?? []).map((entry) => entry[lang as SdeLang]?.trim() ?? '');
  return [...new Set(names)].filter((name) => name && name !== english);
}

export interface NameMatch {
  start: number;
  end: number;
  originals: string[];
}

const isWord = (char: string | undefined) => !!char && /[\p{Script=Latin}\p{N}]/u.test(char);

/** 在一段文字里找出英文官方名称，从左到右，同一处取最长的 */
export function findOfficialNames(text: string, lang: string): NameMatch[] {
  const edges: number[] = [];
  for (let i = 0; i <= text.length; i++) {
    if (!(isWord(text[i - 1]) && isWord(text[i]))) edges.push(i);
  }
  const matches: NameMatch[] = [];
  for (let from = 0; from < edges.length; from++) {
    const start = edges[from]!;
    if (!text[start]?.trim()) continue;
    let last = from;
    while (last + 1 < edges.length && edges[last + 1]! - start <= MAX_NAME_LENGTH) last++;
    for (let to = last; to > from; to--) {
      const end = edges[to]!;
      const name = text.slice(start, end);
      if (!known.has(name)) continue;
      const originals = originalNames(name, lang);
      if (originals.length) matches.push({ start, end, originals });
      // 没有译名的也算认出来了，不再拿它的一部分去匹配别的名称
      from = to - 1;
      break;
    }
  }
  return matches;
}

/** 测试用 */
export const resetOfficialNames = (): void => known.clear();
