import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import type { Mutaplasmid } from '@/core/sde';
import { parseMutationBlocks } from './eft';
import { formatMutatedValue, mutationBounds, type MutationDetails, type RolledMutation } from './exportDetails';

/** 深渊（突变）装备的属性编辑、单件文本的读写。规则按 PyFa。 */

/** 一项可突变的属性：基础装备的值和允许范围（low ≤ high，都是属性原值） */
export interface MutationRange {
  attribute: number;
  base: number;
  low: number;
  high: number;
}

/**
 * 突变质体对这件基础装备的每项属性范围。基础装备没有的属性不突变；
 * 基础值为 0 的属性突变后仍是 0（范围为 [0, 0]，界面不显示）。
 */
export function mutationRanges(
  mutaplasmid: Mutaplasmid,
  baseValue: (attribute: number) => number | undefined,
): MutationRange[] {
  return Object.entries(mutaplasmid.ranges).flatMap(([id, bounds]) => {
    const attribute = Number(id);
    const base = baseValue(attribute);
    if (base === undefined) {
      return [];
    }
    // 基础值为负时，倍率大的一端反而更小
    const ends = bounds.map((bound) => Number((base * bound).toPrecision(12)));
    return [{ attribute, base, low: Math.min(...ends), high: Math.max(...ends) }];
  });
}

export const clampRoll = (range: MutationRange, value: number): number =>
  Math.min(range.high, Math.max(range.low, value));

/** 导入的数值：在范围内（含 PyFa 三位小数取整的误差）时原样保留，否则截到边界 */
const importedRoll = (range: MutationRange, bounds: [number, number], value: number): number => {
  const [low, high] = mutationBounds(bounds);
  const ratio = range.base === 0 ? NaN : value / range.base;
  return ratio >= low && ratio <= high ? value : clampRoll(range, value);
};

/** 按质体补全所有突变属性：没给数值的用基础值（基础值不在范围内时取最近的边界） */
export function completeRolls(
  mutaplasmid: Mutaplasmid,
  baseValue: (attribute: number) => number | undefined,
  rolls: ReadonlyMap<number, number> = new Map(),
  /** 游戏接口给出的是真实数值，不截断 */
  exact = false,
): Record<number, number> {
  const result: Record<number, number> = {};
  for (const range of mutationRanges(mutaplasmid, baseValue)) {
    const value = rolls.get(range.attribute);
    result[range.attribute] =
      value === undefined
        ? clampRoll(range, range.base)
        : exact
          ? value
          : importedRoll(range, mutaplasmid.ranges[String(range.attribute)]!, value);
  }
  return result;
}

/** 把物品换成突变后的版本，保留槽位、状态、弹药和数量 */
export const withMutation = (
  item: FitItem,
  resultType: number,
  mutation: RolledMutation,
): FitItem => ({ ...item, type_id: resultType, mutation: mutation as FitItem['mutation'] });

/** 还原成基础装备 */
export function withoutMutation(item: FitItem): FitItem {
  if (!item.mutation) {
    return item;
  }
  const { mutation, ...rest } = item;
  return { ...rest, type_id: mutation.base };
}

export const replaceItem = (fit: Fit, index: number, item: FitItem): Fit => ({
  ...fit,
  items: fit.items.map((entry, at) => (at === index ? item : entry)),
});

/** 这件装备可用的突变质体，连同突变后的深渊装备 typeID */
export function mutaplasmidsFor(
  table: ReadonlyMap<number, readonly Mutaplasmid[]>,
  base: number,
): { resultType: number; mutaplasmid: Mutaplasmid }[] {
  return [...table].flatMap(([resultType, list]) =>
    list
      .filter((entry) => entry.bases.includes(base))
      .map((mutaplasmid) => ({ resultType, mutaplasmid })),
  );
}

export const mutaplasmidByID = (
  table: ReadonlyMap<number, readonly Mutaplasmid[]>,
  id: number,
): { resultType: number; mutaplasmid: Mutaplasmid } | undefined => {
  for (const [resultType, list] of table) {
    const mutaplasmid = list.find((entry) => entry.id === id);
    if (mutaplasmid) {
      return { resultType, mutaplasmid };
    }
  }
  return undefined;
};

/** 单件深渊装备的文本来源 */
export type SingleItem =
  | { kind: 'link'; typeID: number; itemID: number }
  | {
      kind: 'text';
      baseName: string;
      mutaplasmidName: string;
      attributes: { name: string; value: number }[];
    };

/**
 * 识别单件深渊装备：
 * - 游戏里复制的物品链接 `<url=showinfo:类型//物品编号>名称</url>`（聊天记录里是 `<a href="showinfo:...">`）；
 * - PyFa「复制装备」的三行文本：基础装备 / 突变质体 / `属性 值, ...`（也接受整套装配末尾带 `[n]` 的一段）。
 * 三行文本只看形状，名字认不认得由调用方查。
 */
export function parseSingleItem(input: string): SingleItem | undefined {
  const text = input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
  const link = /showinfo:(\d+)\/\/(\d+)/i.exec(text);
  if (link) {
    return { kind: 'link', typeID: Number(link[1]), itemID: Number(link[2]) };
  }
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const first = lines[0]?.replace(/^\[\d+\]\s*/, '') ?? '';
  if (lines.length < 2 || lines.length > 3 || !first || /^[[<{]/.test(first)) {
    return undefined;
  }
  const [mutation] = parseMutationBlocks([`[1] ${first}`, ...lines.slice(1)]);
  return mutation
    ? {
        kind: 'text',
        baseName: mutation.baseName,
        mutaplasmidName: mutation.mutaplasmidName,
        attributes: mutation.attributes,
      }
    : undefined;
}

/** 单件文本，和 PyFa「复制装备」的写法一致；整套 EFT 文末的突变段也用它 */
export const formatMutation = (
  mutation: MutationDetails,
  nameOf: (typeID: number) => string,
  prefix = '',
): string =>
  [
    `${prefix}${nameOf(mutation.base)}`,
    `  ${nameOf(mutation.mutaplasmid)}`,
    `  ${mutation.attributes.map((entry) => `${entry.name} ${formatMutatedValue(entry.value)}`).join(', ')}`,
  ].join('\n');

/* ---------- 显示 ---------- */

const UNIT_MILLISECONDS = 101;
const UNIT_INVERSE_PERCENT = new Set([108, 111]);
const UNIT_MODIFIER_PERCENT = 109;
const UNIT_ABSOLUTE_PERCENT = 127;

/** 属性原值 → 输入框里的数（毫秒 → 秒、倍率 → 百分比等，和 PyFa 一致） */
export const toDisplay = (unitID: number | undefined, value: number): number => {
  const shown =
    unitID === UNIT_MILLISECONDS
      ? value / 1000
      : unitID !== undefined && UNIT_INVERSE_PERCENT.has(unitID)
        ? (1 - value) * 100
        : unitID === UNIT_MODIFIER_PERCENT
          ? (value - 1) * 100
          : unitID === UNIT_ABSOLUTE_PERCENT
            ? value * 100
            : value;
  return Number(shown.toPrecision(10));
};

export const fromDisplay = (unitID: number | undefined, shown: number): number => {
  const value =
    unitID === UNIT_MILLISECONDS
      ? shown * 1000
      : unitID !== undefined && UNIT_INVERSE_PERCENT.has(unitID)
        ? 1 - shown / 100
        : unitID === UNIT_MODIFIER_PERCENT
          ? shown / 100 + 1
          : unitID === UNIT_ABSOLUTE_PERCENT
            ? shown / 100
            : shown;
  return Number(value.toPrecision(12));
};

/** 数据里的“越大越好”对这几种装备是反的（按 PyFa）：`物品组:属性名` */
const HIGH_IS_GOOD: Record<string, boolean> = {
  '65:speedFactor': false,
  '60:duration': true,
  '515:siegeLocalLogisticsDurationBonus': false,
};

export const highIsGood = (
  groupID: number | undefined,
  attribute: { name: string; highIsGood?: boolean },
): boolean => HIGH_IS_GOOD[`${groupID}:${attribute.name}`] ?? attribute.highIsGood ?? true;
