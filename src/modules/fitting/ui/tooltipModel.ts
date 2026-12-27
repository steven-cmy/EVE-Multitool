import {
  pickText,
  type SdeDogmaAttribute,
  type SdeDogmaEffect,
  type SdeDogmaUnit,
  type SdeTypeDogma,
} from '@/core/sde';
import { formatAttributeValue } from '@/core/sde/format';
import type { FitItem } from '@eveshipfit/dogma-engine';
import { mutatedValues } from '@/modules/fitting/domain/exportDetails';

/**
 * 装配页装备提示里的“主要属性”：全部由 SDE 的属性 / 效果数据推导，不按物品写死。
 *
 * - 装配资源：属性分类 Fitting(1) 里的非零属性（CPU、能量栅格、校准值……）。
 * - 主要属性有三个来源：
 *   1. 武器分类（炮台 29 / 导弹 30）里的属性：伤害系数、射速、射程、失准、跟踪；
 *   2. 物品自己的效果（modifierInfo）里用作加成来源的属性：护盾增量、抗性加成、速度加成……；
 *   3. 护盾 / 装甲 / 结构 / 电容 / 目标锁定 / 速度 / 电子战 等“性能”分类里的属性（主动装备的回复量等）。
 * - 弹药的单发伤害按伤害分类（29/30 里单位为伤害的属性）逐类型列出，并算出 DPS。
 */

export const FITTING_CATEGORY = 1;
/** 炮台、导弹分类 */
export const WEAPON_CATEGORIES: ReadonlySet<number> = new Set([29, 30]);
/** 护盾 / 装甲 / 结构 / 电容 / 锁定 / 速度 / 远程协助 / 电子战 / 采矿 */
export const PERFORMANCE_CATEGORIES: ReadonlySet<number> = new Set([
  2, 3, 4, 5, 6, 17, 20, 21, 22, 23, 24, 25, 26, 27, 28, 51,
]);
/** 单位：伤害 / 生命值（同一个 unitID） */
const UNIT_HP = 113;
const UNIT_METERS = 1;
const UNIT_MILLISECONDS = 101;
const UNIT_MODIFIER_PERCENT = 124;
/** 循环时间：主动装备都有，属于杂项分类，单独放行 */
const CYCLE_TIME_ATTRIBUTE = 73;
const DAMAGE_MULTIPLIER_ATTRIBUTE = 64;
const RATE_OF_FIRE_ATTRIBUTE = 51;
const CPU_ATTRIBUTE = 50;
const POWER_ATTRIBUTE = 30;
const CAPACITOR_CATEGORY = 5;
const SPEED_CATEGORY = 17;
/** 最多显示的行数 */
export const TOOLTIP_ROW_LIMIT = 12;

export type TipKind =
  'dot' | 'fit' | 'power' | 'range' | 'damage' | 'time' | 'cap' | 'hp' | 'speed';

export interface TipRow {
  key: string;
  label: string;
  value: string;
  kind: TipKind;
  /** SDE 里这个属性的图标 */
  iconID?: number;
}

/** CPU 和能量栅格的行键：显示在同一行，只留图标 */
export const RESOURCE_ROWS: ReadonlySet<string> = new Set(['a50', 'a30']);

export interface TooltipContext {
  attributes: Map<number, SdeDogmaAttribute>;
  units: Map<number, SdeDogmaUnit>;
  /** 属性名、数字和单位用的语言 */
  lang: string;
  /** 弹药 DPS 一行的名称 */
  dpsLabel: string;
}

export interface TooltipInput {
  dogma?: SdeTypeDogma;
  effects: (SdeDogmaEffect | undefined)[];
  chargeDogma?: SdeTypeDogma;
}

interface Candidate {
  attribute: SdeDogmaAttribute;
  value: number;
}

const attributeLabel = (attribute: SdeDogmaAttribute, lang: string): string =>
  pickText(attribute.displayName, lang) || attribute.name;

const isWeaponCategory = (attribute: SdeDogmaAttribute): boolean =>
  attribute.attributeCategoryID !== undefined &&
  WEAPON_CATEGORIES.has(attribute.attributeCategoryID);

const kindFor = (attribute: SdeDogmaAttribute): TipKind => {
  const category = attribute.attributeCategoryID;
  if (category === FITTING_CATEGORY) {
    return attribute.attributeID === POWER_ATTRIBUTE ? 'power' : 'fit';
  }
  if (category === CAPACITOR_CATEGORY) {
    return 'cap';
  }
  if (category === SPEED_CATEGORY) {
    return 'speed';
  }
  switch (attribute.unitID) {
    case UNIT_METERS:
      return 'range';
    case UNIT_MILLISECONDS:
      return 'time';
    case UNIT_HP:
      return isWeaponCategory(attribute) ? 'damage' : 'hp';
    default:
      return 'dot';
  }
};

const format = (attribute: SdeDogmaAttribute, value: number, ctx: TooltipContext): string => {
  const unitName = pickText(ctx.units.get(attribute.unitID ?? -1)?.displayName, ctx.lang);
  const text = formatAttributeValue(value, attribute.unitID, ctx.lang, unitName).text;
  return attribute.unitID === UNIT_MODIFIER_PERCENT && value > 0 ? `+${text}` : text;
};

const number = (value: number, lang: string, digits = 1): string =>
  value.toLocaleString(lang, { maximumFractionDigits: digits });

/**
 * 同值同单位的一组属性（例如四种伤害类型的抗性加成）合并成一行：
 * 名称保留所有名称共有的前缀和后缀，去掉中间区分伤害类型的部分。
 */
export const mergeLabels = (names: string[]): string => {
  if (names.length < 2) {
    return names[0] ?? '';
  }
  const spaced = names.every((name) => /\s/.test(name));
  const parts = names.map((name) => (spaced ? name.split(/\s+/) : [...name]));
  const first = parts[0]!;
  let prefix = 0;
  while (prefix < first.length && parts.every((p) => p[prefix] === first[prefix])) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < first.length - prefix &&
    parts.every((p) => p[p.length - 1 - suffix] === first[first.length - 1 - suffix])
  ) {
    suffix += 1;
  }
  const kept = [...first.slice(0, prefix), ...first.slice(first.length - suffix)];
  return kept.length === 0 ? names.join(' / ') : kept.join(spaced ? ' ' : '');
};

/** 物品自己的效果里作为加成来源的属性 id */
export const modifierSourceIds = (effects: (SdeDogmaEffect | undefined)[]): Set<number> => {
  const ids = new Set<number>();
  for (const effect of effects) {
    for (const modifier of effect?.modifierInfo ?? []) {
      if (modifier.modifyingAttributeID !== undefined) {
        ids.add(modifier.modifyingAttributeID);
      }
    }
  }
  return ids;
};

const valueMap = (dogma?: SdeTypeDogma): Map<number, number> =>
  new Map((dogma?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]));

/**
 * 突变装备的属性：随机到的数值优先，其余取基础装备的；SDE 里深渊装备自己的属性只是模板，
 * 只用来补基础装备没有的。效果用深渊装备自己的。
 */
export const mutatedDogma = (
  own: SdeTypeDogma | undefined,
  base: SdeTypeDogma | undefined,
  mutation: NonNullable<FitItem['mutation']>,
): SdeTypeDogma | undefined => {
  if (!own) {
    return undefined;
  }
  const values = new Map([
    ...valueMap(own),
    ...valueMap(base),
    ...mutatedValues({ mutation } as FitItem),
  ]);
  return {
    ...own,
    dogmaAttributes: [...values].map(([attributeID, value]) => ({ attributeID, value })),
  };
};

export const buildTooltipRows = (input: TooltipInput, ctx: TooltipContext): TipRow[] => {
  const values = valueMap(input.dogma);
  const chargeValues = valueMap(input.chargeDogma);
  const sources = modifierSourceIds(input.effects);

  const fitting: Candidate[] = [];
  const main: Candidate[] = [];
  for (const [attributeID, value] of values) {
    const attribute = ctx.attributes.get(attributeID);
    if (!attribute?.published || value === 0 || !Number.isFinite(value)) {
      continue;
    }
    const category = attribute.attributeCategoryID;
    if (category === FITTING_CATEGORY) {
      fitting.push({ attribute, value });
    } else if (
      (category !== undefined &&
        (WEAPON_CATEGORIES.has(category) || PERFORMANCE_CATEGORIES.has(category))) ||
      sources.has(attributeID) ||
      attributeID === CYCLE_TIME_ATTRIBUTE
    ) {
      main.push({ attribute, value });
    }
  }
  // CPU、能量栅格在前，其余（校准值等）按属性 id
  const fitRank = (id: number) => (id === CPU_ATTRIBUTE ? 0 : id === POWER_ATTRIBUTE ? 1 : 2);
  fitting.sort(
    (a, b) =>
      fitRank(a.attribute.attributeID) - fitRank(b.attribute.attributeID) ||
      a.attribute.attributeID - b.attribute.attributeID,
  );

  const rows: TipRow[] = fitting.map(({ attribute, value }) => ({
    key: `a${attribute.attributeID}`,
    label: attributeLabel(attribute, ctx.lang),
    value: format(attribute, value, ctx),
    kind: kindFor(attribute),
    iconID: attribute.iconID,
  }));

  // 弹药：每发伤害（含装备的伤害系数）逐类型列出，再给出 DPS
  const multiplier = values.get(DAMAGE_MULTIPLIER_ATTRIBUTE) ?? 1;
  const rateOfFire = values.get(RATE_OF_FIRE_ATTRIBUTE) ?? 0;
  const damageParts: Candidate[] = [];
  for (const [attributeID, value] of chargeValues) {
    const attribute = ctx.attributes.get(attributeID);
    if (
      attribute?.published &&
      attribute.unitID === UNIT_HP &&
      isWeaponCategory(attribute) &&
      value > 0
    ) {
      damageParts.push({ attribute, value });
    }
  }
  for (const { attribute, value } of damageParts) {
    rows.push({
      key: `damage${attribute.attributeID}`,
      label: attributeLabel(attribute, ctx.lang),
      value: number(value * multiplier, ctx.lang),
      kind: 'damage',
      iconID: attribute.iconID,
    });
  }
  if (damageParts.length > 0 && rateOfFire > 0) {
    const perShot = damageParts.reduce((sum, part) => sum + part.value, 0) * multiplier;
    rows.push({
      key: 'dps',
      label: ctx.dpsLabel,
      value: `${number(perShot / (rateOfFire / 1000), ctx.lang)} dps`,
      kind: 'damage',
    });
  }

  // 同单位同分类同数值的属性合并成一行
  const groupKey = ({ attribute, value }: Candidate) =>
    `${attribute.unitID ?? ''}:${attribute.attributeCategoryID ?? ''}:${value}`;
  const groups = new Map<string, Candidate[]>();
  for (const candidate of main) {
    groups.set(groupKey(candidate), [...(groups.get(groupKey(candidate)) ?? []), candidate]);
  }
  const placed = new Set<string>();
  for (const candidate of main) {
    const key = groupKey(candidate);
    if (placed.has(key)) {
      continue;
    }
    placed.add(key);
    const group = groups.get(key)!;
    const names = group.map((item) => attributeLabel(item.attribute, ctx.lang));
    rows.push({
      key: `a${group.map((item) => item.attribute.attributeID).join('-')}`,
      label: mergeLabels(names),
      value: format(candidate.attribute, candidate.value, ctx),
      kind: kindFor(candidate.attribute),
      iconID: candidate.attribute.iconID,
    });
  }

  return rows.slice(0, TOOLTIP_ROW_LIMIT);
};
