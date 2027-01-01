import {
  getGroup,
  getType,
  pickLocale,
  pickText,
  type Localized,
  type SdeDogmaAttribute,
  type SdeDogmaUnit,
  type SdeTypeDogma,
} from '@/core/sde';
import { formatAttributeValue, type AttributeLink } from '@/core/sde/format';
import type { DamageValues } from '@/shared/fit/resist';

/**
 * 物品属性表的数据模型：把 dogma 属性整理成分组的行。
 * 详情页的“属性”标签和“对比”标签共用同一份逻辑，保证两处显示一致。
 */

export const OTHER_CATEGORY = -1;

/** SDE 的分类名只有英文，译名在文案里（types.attributes.category.<id>）；不在这里的新分类显示 SDE 原名 */
export const TRANSLATED_CATEGORIES: ReadonlySet<number> = new Set([
  1, 2, 3, 4, 5, 6, 8, 10, 12, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34,
  36, 37, 38, 39, 40, 41, 42, 51, 52,
]);
/** Miscellaneous 和 NULL 并进“其他” */
const OTHER_CATEGORIES = new Set([7, 9]);

export type ResistLayer = 'shield' | 'armor' | 'hull';

/** 各层四种伤害的共振属性（顺序同 DAMAGE_KEYS，见 shared/fit/resist）；抗性 = 1 - 共振 */
export const RESIST_ATTRIBUTES: Record<ResistLayer, readonly [number, number, number, number]> = {
  shield: [271, 274, 273, 272],
  armor: [267, 270, 269, 268],
  hull: [113, 110, 109, 111],
};

export type SensorKind = 'radar' | 'ladar' | 'magnetometric' | 'gravimetric';

/** 雷达 / 光雷达 / 磁力 / 引力 感应强度的属性 id */
export const SENSOR_ATTRIBUTES: Record<SensorKind, number> = {
  radar: 208,
  ladar: 209,
  magnetometric: 210,
  gravimetric: 211,
};

export interface ResolvedLabel {
  localized?: Localized;
  fallback?: string;
}

export interface AttributeRow {
  /** 行的稳定 id，对比时按它对齐：`a123`、`resist:shield`、`sensor` */
  id: string;
  name: string;
  kind: 'text' | 'resist' | 'sensor';
  /** 文本值；resist/sensor 行也有一份可读文本（用于 title） */
  value: string;
  link?: AttributeLink;
  resist?: DamageValues;
  sensor?: { type: SensorKind; value: number };
  /** 判断两个物品这一行是否相同用的键 */
  cmpKey: string;
  /** SDE 标为未发布的属性（只在打开“显示未发布”后出现） */
  unpublished?: boolean;
  /** 可着色的数值（只有普通数值属性和感应强度有；名称/链接/大小等不着色） */
  num?: number;
  /** SDE 的 highIsGood；undefined 表示 SDE 没给方向 */
  highIsGood?: boolean;
  /** 估价（ISK）：用统一的价格组件显示 */
  price?: number;
}

export interface AttributeGroup {
  key: string;
  title: string;
  rows: AttributeRow[];
}

export interface AttributeContext {
  attributes: Map<number, SdeDogmaAttribute>;
  units: Map<number, SdeDogmaUnit>;
  categoryNames: Map<number, string>;
  /** 属性名、数字和单位用的语言 */
  lang: string;
  /** 数值引用的物品、分组名称用的语言，默认同 lang */
  nameLang?: string;
  /** 解析单位 115/116/119 的名字；key 为 `unitID:value` */
  labels: Map<string, ResolvedLabel>;
  /** 也列出未发布的属性；没有本地化名称的用 SDE 里的原始英文名 */
  showUnpublished?: boolean;
  /** i18n 取词 */
  t: (key: string) => string;
}

const labelFor = (ctx: AttributeContext, key: string, fallback: string): string => {
  const resolved = ctx.labels.get(key);
  if (!resolved) {
    return fallback;
  }
  // 119 引用的是属性，属性名跟随界面语言
  const localized = key.startsWith('119:')
    ? pickText(resolved.localized, ctx.lang)
    : pickLocale(resolved.localized, ctx.nameLang ?? ctx.lang);
  return localized || resolved.fallback || fallback;
};

/** 单位是“物品组/物品/属性”引用的属性，需要把数值解析成名字 */
export const resolveLinkedNames = async (
  typeDogma: SdeTypeDogma | undefined,
  attributeMap: Map<number, SdeDogmaAttribute>,
  showUnpublished = false,
): Promise<Map<string, ResolvedLabel>> => {
  const resolved = new Map<string, ResolvedLabel>();
  if (!typeDogma) {
    return resolved;
  }

  const tasks: Promise<void>[] = [];

  for (const entry of typeDogma.dogmaAttributes) {
    const attribute = attributeMap.get(entry.attributeID);
    if (!attribute?.unitID || !(attribute.published || showUnpublished)) {
      continue;
    }
    const key = `${attribute.unitID}:${entry.value}`;

    if (attribute.unitID === 115) {
      tasks.push(
        getGroup(entry.value).then((group) => {
          if (group) {
            resolved.set(key, { localized: group.name });
          }
        }),
      );
    } else if (attribute.unitID === 116) {
      tasks.push(
        getType(entry.value).then((type) => {
          if (type) {
            resolved.set(key, { localized: type.name });
          }
        }),
      );
    } else if (attribute.unitID === 119) {
      const target = attributeMap.get(entry.value);
      if (target) {
        resolved.set(key, { localized: target.displayName, fallback: target.name });
      }
    }
  }

  await Promise.all(tasks);
  return resolved;
};

const percent = (value: number): string => `${Math.round(value * 100)}%`;

/** 把某一层的 4 条共振属性合成一行；四条不齐就不合并 */
const resistRow = (
  layer: ResistLayer,
  values: Map<number, number>,
  ctx: AttributeContext,
): AttributeRow | undefined => {
  const ids = RESIST_ATTRIBUTES[layer];
  if (!ids.every((id) => values.has(id))) {
    return undefined;
  }
  const [em, thermal, kinetic, explosive] = ids.map((id) =>
    Math.min(1, Math.max(0, 1 - (values.get(id) as number))),
  ) as [number, number, number, number];
  const resist: DamageValues = { em, thermal, kinetic, explosive };
  return {
    id: `resist:${layer}`,
    name: ctx.t(`types.resist.${layer}`),
    kind: 'resist',
    value: [em, thermal, kinetic, explosive].map(percent).join(' / '),
    resist,
    cmpKey: [em, thermal, kinetic, explosive].map((v) => v.toFixed(4)).join('|'),
  };
};

/** 感应强度：四种里只有一个不为 0，只显示那一个 */
const sensorRow = (
  values: Map<number, number>,
  ctx: AttributeContext,
): AttributeRow | undefined => {
  let best: { type: SensorKind; value: number } | undefined;
  for (const [type, id] of Object.entries(SENSOR_ATTRIBUTES) as [SensorKind, number][]) {
    const value = values.get(id) ?? 0;
    if (value > 0 && (!best || value > best.value)) {
      best = { type, value };
    }
  }
  if (!best) {
    return undefined;
  }
  const attribute = ctx.attributes.get(SENSOR_ATTRIBUTES[best.type]);
  const unitName = pickText(ctx.units.get(attribute?.unitID ?? -1)?.displayName, ctx.lang);
  const text = formatAttributeValue(best.value, attribute?.unitID, ctx.lang, unitName).text;
  return {
    id: 'sensor',
    name: ctx.t('fitting.rows.sensor'),
    kind: 'sensor',
    value: text,
    sensor: best,
    cmpKey: `${best.type}:${best.value}`,
    num: best.value,
    highIsGood: attribute?.highIsGood ?? true,
  };
};

const RESIST_ID_TO_LAYER = new Map<number, ResistLayer>(
  (Object.entries(RESIST_ATTRIBUTES) as [ResistLayer, readonly number[]][]).flatMap(
    ([layer, ids]) => ids.map((id) => [id, layer] as [number, ResistLayer]),
  ),
);
/** 结构抗性在 SDE 里还有一组重复属性（974-977），和 109-113 同值，已合并进结构抗性条时不再重复显示 */
/** 值是名字/大小/是否/等级（科技/Meta 等级高低不代表好坏）的单位，不参与着色 */
const NON_NUMERIC_UNITS = new Set([115, 116, 117, 119, 137, 140]);
const HULL_DUPLICATE_IDS = new Set([974, 975, 976, 977]);
const SENSOR_IDS = new Set<number>(Object.values(SENSOR_ATTRIBUTES));

/** dogma 属性 → 分组行；抗性按层合并、感应强度只留非 0 的那一个 */
export const buildAttributeGroups = (
  dogma: SdeTypeDogma | undefined,
  ctx: AttributeContext,
): AttributeGroup[] => {
  const entries = dogma?.dogmaAttributes ?? [];
  const values = new Map(entries.map((entry) => [entry.attributeID, entry.value]));
  const byCategory = new Map<number, AttributeRow[]>();
  const placed = new Set<string>();

  const push = (categoryID: number, row: AttributeRow) => {
    const rows = byCategory.get(categoryID) ?? [];
    rows.push(row);
    byCategory.set(categoryID, rows);
  };

  for (const entry of entries) {
    const attribute = ctx.attributes.get(entry.attributeID);
    if (!attribute || !(attribute.published || ctx.showUnpublished)) {
      continue;
    }
    const category = attribute.attributeCategoryID ?? OTHER_CATEGORY;
    const categoryID = OTHER_CATEGORIES.has(category) ? OTHER_CATEGORY : category;

    if (
      HULL_DUPLICATE_IDS.has(attribute.attributeID) &&
      RESIST_ATTRIBUTES.hull.every((id) => values.has(id))
    ) {
      continue;
    }

    const layer = RESIST_ID_TO_LAYER.get(attribute.attributeID);
    if (layer) {
      const row = resistRow(layer, values, ctx);
      if (row) {
        if (!placed.has(row.id)) {
          placed.add(row.id);
          push(categoryID, row);
        }
        continue;
      }
    }

    if (SENSOR_IDS.has(attribute.attributeID)) {
      if (!placed.has('sensor')) {
        placed.add('sensor');
        const row = sensorRow(values, ctx);
        if (row) {
          push(categoryID, row);
        }
      }
      continue;
    }

    const unitName = pickText(ctx.units.get(attribute.unitID ?? -1)?.displayName, ctx.lang);
    const formatted = formatAttributeValue(entry.value, attribute.unitID, ctx.lang, unitName);
    const needsName =
      attribute.unitID === 115 || attribute.unitID === 116 || attribute.unitID === 119;
    const valueKey = attribute.unitID ? `${attribute.unitID}:${entry.value}` : '';
    const text = needsName ? labelFor(ctx, valueKey, formatted.text) : formatted.text;

    push(categoryID, {
      id: `a${attribute.attributeID}`,
      name: pickText(attribute.displayName, ctx.lang) || attribute.name,
      kind: 'text',
      value: text,
      link: needsName ? formatted.link : undefined,
      cmpKey: String(entry.value),
      num:
        NON_NUMERIC_UNITS.has(attribute.unitID ?? -1) || !Number.isFinite(entry.value)
          ? undefined
          : entry.value,
      highIsGood: attribute.highIsGood,
      ...(attribute.published ? {} : { unpublished: true }),
    });
  }

  return [...byCategory.entries()]
    .sort((a, b) => {
      if (a[0] === OTHER_CATEGORY) return 1;
      if (b[0] === OTHER_CATEGORY) return -1;
      return a[0] - b[0];
    })
    .map(([categoryID, rows]) => ({
      key: String(categoryID),
      title:
        categoryID === OTHER_CATEGORY
          ? ctx.t('types.attributes.other')
          : TRANSLATED_CATEGORIES.has(categoryID)
            ? ctx.t(`types.attributes.category.${categoryID}`)
            : (ctx.categoryNames.get(categoryID) ?? String(categoryID)),
      rows,
    }));
};
