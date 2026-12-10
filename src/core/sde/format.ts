import i18n from '@/core/i18n';

/**
 * 属性值的显示规则（与 EVE 客户端 / pyfa 的通行显示方式一致）。
 *
 * 纯函数：除了读取 i18n 文案（117/137/140），不做任何网络或状态访问。
 */

export interface AttributeLink {
  name: 'types-showinfo' | 'group';
  params: Record<string, number>;
}

export interface FormattedAttribute {
  text: string;
  link?: AttributeLink;
}

const numberFormat = (value: number, lang: string, maximumFractionDigits = 2): string =>
  value.toLocaleString(lang, { maximumFractionDigits });

const percent = (value: number, lang: string): string =>
  `${numberFormat(value, lang)} %`;

const SIZE_CLASS_KEYS: Record<number, string> = {
  1: 'small',
  2: 'medium',
  3: 'large',
  4: 'extraLarge',
};

/**
 * 把 dogma 属性值按 unitID 转成显示文本。
 *
 * @param unitName 未知单位的 displayName（旧行为：数值 + 单位名）
 */
export function formatAttributeValue(
  value: number,
  unitID: number | undefined,
  lang: string,
  unitName?: string,
): FormattedAttribute {
  if (!Number.isFinite(value)) {
    return { text: String(value) };
  }

  switch (unitID) {
    case 1:
      return value >= 10000
        ? { text: `${numberFormat(value / 1000, lang)} km` }
        : { text: `${numberFormat(value, lang)} m` };
    case 3:
      return { text: `${numberFormat(value, lang)} s` };
    case 101:
      return { text: `${numberFormat(value / 1000, lang)} s` };
    case 104:
      return { text: `${numberFormat(value, lang)} x` };
    case 105:
      return { text: percent(value, lang) };
    case 108:
      return { text: percent((1 - value) * 100, lang) };
    case 109: {
      const delta = (value - 1) * 100;
      return { text: delta > 0 ? `+${percent(delta, lang)}` : percent(delta, lang) };
    }
    case 111:
      return { text: percent((1 - value) * 100, lang) };
    case 115:
      return { text: `#${value}`, link: { name: 'group', params: { groupid: value } } };
    case 116:
      return { text: `#${value}`, link: { name: 'types-showinfo', params: { typeid: value } } };
    case 117: {
      const key = SIZE_CLASS_KEYS[value];
      return {
        text: key
          ? i18n.global.t(`types.attributes.size.${key}`)
          : numberFormat(value, lang),
      };
    }
    case 119:
      return { text: `#${value}` };
    case 121:
      return { text: percent(value, lang) };
    case 127:
      return { text: percent(value * 100, lang) };
    case 137:
      return { text: value === 1 ? i18n.global.t('types.attributes.yes') : i18n.global.t('types.attributes.no') };
    case 139:
      return { text: value > 0 ? `+${numberFormat(value, lang)}` : numberFormat(value, lang) };
    case 140:
      return { text: i18n.global.t('types.attributes.level', { level: numberFormat(value, lang) }) };
    default:
      return {
        text: unitName
          ? `${numberFormat(value, lang)} ${unitName}`
          : numberFormat(value, lang),
      };
  }
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

/** 技能等级显示为罗马数字 I～V（超出范围时退回数字） */
export const romanLevel = (level: number): string => ROMAN[level - 1] ?? String(level);
