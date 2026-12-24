/**
 * 读玩家输入的 ISK 金额：千分位和小数点按界面语言，认各语言的简写（`1.5b`、`200 mil`、`5万`、`1,5 Mrd`、`20 млн`）。
 * 读不出、或有歧义时返回 undefined，由界面提示，不猜成别的数。
 */

/** 单位换成倍数；写法一律小写，全角已转半角。各语言的写法在任何界面语言下都认，只有意思冲突的按语言区分（见 OVERRIDES） */
const UNITS: Readonly<Record<string, number>> = {
  // 英文和游戏里通用的写法
  ...{ k: 1e3, thousand: 1e3, m: 1e6, mil: 1e6, mill: 1e6, million: 1e6, millions: 1e6 },
  ...{ b: 1e9, bil: 1e9, bill: 1e9, bn: 1e9, billion: 1e9, billions: 1e9, t: 1e12, tn: 1e12, trillion: 1e12, trillions: 1e12 },
  // 中文、日文、韩文
  ...{ 千: 1e3, 万: 1e4, 萬: 1e4, 十万: 1e5, 百万: 1e6, 百萬: 1e6, 千万: 1e7, 千萬: 1e7, 亿: 1e8, 億: 1e8, 十亿: 1e9, 百亿: 1e10, 千亿: 1e11, 万亿: 1e12, 兆: 1e12 },
  ...{ 천: 1e3, 만: 1e4, 십만: 1e5, 백만: 1e6, 천만: 1e7, 억: 1e8, 십억: 1e9, 백억: 1e10, 천억: 1e11, 조: 1e12 },
  // 德文
  ...{ tsd: 1e3, tausend: 1e3, mio: 1e6, millionen: 1e6, mrd: 1e9, milliarde: 1e9, milliarden: 1e9 },
  // 法文
  ...{ mille: 1e3, md: 1e9, mds: 1e9, milliard: 1e9, milliards: 1e9 },
  // 西班牙文
  ...{ millon: 1e6, millón: 1e6, millones: 1e6, 'mil millones': 1e9 },
  // 俄文（кк 是玩家常用的百万）
  ...{ к: 1e3, тыс: 1e3, тысяча: 1e3, тысячи: 1e3, тысяч: 1e3, кк: 1e6, млн: 1e6, миллион: 1e6, миллиона: 1e6, миллионов: 1e6 },
  ...{ ккк: 1e9, млрд: 1e9, миллиард: 1e9, миллиарда: 1e9, миллиардов: 1e9, трлн: 1e12 },
};

/** 欧洲大陆的 Billion / Trillion 比英文大一千倍以上，两种都有人用；不猜，让人改用没有歧义的写法 */
const LONG_SCALE = { billion: 0, billions: 0, trillion: 0, trillions: 0 };
const OVERRIDES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  de: LONG_SCALE,
  fr: LONG_SCALE,
  es: { ...LONG_SCALE, mil: 1e3 },
  // 中文的“兆”有百万和万亿两种意思；5w 是常见的“五万”
  zh: { 兆: 0, w: 1e4 },
};

const unitOf = (word: string, locale: string): number | undefined => {
  if (!word) return 1;
  const name = word.replace(/\.$/, '');
  return (OVERRIDES[locale.slice(0, 2)]?.[name] ?? UNITS[name]) || undefined;
};

const separators = new Map<string, { group: string; decimal: string }>();
/** 这种语言的千分位和小数点 */
export function separatorsOf(locale: string): { group: string; decimal: string } {
  let found = separators.get(locale);
  if (!found) {
    const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
    const of = (type: string) => parts.find((part) => part.type === type)?.value;
    found = { group: of('group') ?? ',', decimal: of('decimal') ?? '.' };
    separators.set(locale, found);
  }
  return found;
}

/** 三位一组才算千分位；`0.500` 这样以 0 开头的不算 */
const GROUPED = { ',': /^[1-9]\d{0,2}(,\d{3})+$/, '.': /^[1-9]\d{0,2}(\.\d{3})+$/ } as const;

function readNumber(text: string, decimal: string): number | undefined {
  if (!/^(\d[\d.,]*|[.,]\d+)$/.test(text)) return undefined;
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  let plain = text;
  if (comma >= 0 && dot >= 0) {
    // 两种都有：靠后的是小数点，只能有一个；前面的必须三位一组
    const [point, group] = comma > dot ? ([',', '.'] as const) : (['.', ','] as const);
    const at = text.indexOf(point);
    if (at !== text.lastIndexOf(point) || !GROUPED[group].test(text.slice(0, at))) return undefined;
    plain = `${text.slice(0, at).split(group).join('')}.${text.slice(at + 1)}`;
  } else if (comma >= 0 || dot >= 0) {
    const mark = comma >= 0 ? ',' : '.';
    const many = text.indexOf(mark) !== text.lastIndexOf(mark);
    // 只有一个、又正好是本语言的小数点，就是小数；否则能当千分位的当千分位
    if ((many || mark !== decimal) && GROUPED[mark].test(text)) plain = text.split(mark).join('');
    else if (many) return undefined;
    else plain = text.replace(mark, '.');
  }
  const value = Number(plain);
  return Number.isFinite(value) ? value : undefined;
}

/** 双精度能精确到个位的上限，再大就显示不出输入的数了 */
const LIMIT = Number.MAX_SAFE_INTEGER;

/** `1.5b`、`1,234.56 ISK`、`3亿5000万` → 数值（精确到分）；空的、读不出的返回 undefined */
export function parseIsk(input: string, locale: string): number | undefined {
  let text = input.normalize('NFKC').toLowerCase().replace(/[\u2212\u2013]/g, '-').replace(/^\s*isk(?![a-z])|(?<![a-z])isk\.?\s*$/g, '').trim();
  const negative = text.startsWith('-');
  if (negative) text = text.slice(1).trim();
  // 数字之间的空格和撇号都是千分位，但必须三位一组，免得把两个数连成一个
  text = text.replace(/(?<![\d.,])\d{1,3}(?:[\s'’_]\d{3})+(?!\d)/g, (run) => run.replace(/\D/g, ''));
  if (!text) return undefined;

  const { decimal } = separatorsOf(locale);
  const part = /([\d.,]+)\s*([^\d.,\s-][^\d,-]*)?/y;
  let total = 0;
  let last = Infinity;
  let at = 0;
  while (at < text.length) {
    part.lastIndex = at;
    const match = part.exec(text);
    if (!match) return undefined;
    const value = readNumber(match[1]!, decimal);
    const unit = unitOf((match[2] ?? '').trim().replace(/\s+/g, ' '), locale);
    // “3亿5000万”可以相加，单位要越来越小；“1亿5”有两种读法，不认
    if (value === undefined || unit === undefined || unit >= last || (at > 0 && unit === 1)) return undefined;
    total += value * unit;
    last = unit;
    at = part.lastIndex;
  }
  const rounded = Number(total.toFixed(2));
  return rounded <= LIMIT ? (negative ? -rounded : rounded) : undefined;
}

/** 输入框里的写法：带千分位，有小数才写小数 */
export const iskText = (value: number, locale: string, maximumFractionDigits = 2): string =>
  value.toLocaleString(locale, { maximumFractionDigits, useGrouping: 'always' as unknown as boolean });

/**
 * 边输边加千分位。只处理纯数字（可带一个本语言的小数点）；用户自己打的分隔符原样留着，免得把 `1,5b` 改成 `15b`。
 * previous 是上一次框里的字，caret 是光标位置；返回新的字和光标，不用改时返回 undefined
 */
export function regroup(text: string, caret: number, previous: string, locale: string): { text: string; caret: number } | undefined {
  const { group, decimal } = separatorsOf(locale);
  const strip = (value: string) => value.split(group).join('');
  const grouped = (value: string) => {
    const [whole = '', ...rest] = value.split(decimal);
    return [whole.replace(/\B(?=(\d{3})+$)/g, group), ...rest].join(decimal);
  };
  const plain = strip(text);
  if (!/^\d+$/.test(plain.split(decimal)[0] ?? '') || !/^\d*$/.test(plain.split(decimal).slice(1).join('x'))) return undefined;
  // 多出来的分隔符是用户刚打的，或之前就没对齐：不动
  const count = (value: string) => value.split(group).length;
  if (count(text) > count(previous) || (text.includes(group) && previous !== grouped(strip(previous)))) return undefined;
  const next = grouped(plain);
  if (next === text) return undefined;
  // 光标左边有几个数字，改完以后还是几个
  let left = strip(text.slice(0, caret)).length;
  let at = 0;
  while (at < next.length && left > 0) if (next[at++] !== group) left--;
  return { text: next, caret: at };
}
