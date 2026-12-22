import i18n from '@/core/i18n';
import { esiFetch } from './rateLimit';

/** 游戏里一件突变（深渊）物品的真实数值 */
export interface DynamicItem {
  /** 突变前的物品 typeID */
  base: number;
  /** 突变质体 typeID */
  mutaplasmid: number;
  /** 物品的全部属性（包括没有突变的） */
  attributes: Map<number, number>;
}

interface EsiDynamicItem {
  source_type_id: number;
  mutator_type_id: number;
  dogma_attributes: { attribute_id: number; value: number }[];
}

/** 公开接口，不需要登录；响应带 Expires，由浏览器缓存 */
export async function fetchDynamicItem(typeID: number, itemID: number): Promise<DynamicItem> {
  const response = await esiFetch(
    `https://esi.evetech.net/latest/dogma/dynamic/items/${typeID}/${itemID}/?datasource=tranquility`,
  );
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? i18n.global.t('fitting.mutation.itemNotFound')
        : i18n.global.t('fitting.mutation.itemFailed', { status: response.status }),
    );
  }
  const raw = (await response.json()) as EsiDynamicItem;
  return {
    base: raw.source_type_id,
    mutaplasmid: raw.mutator_type_id,
    attributes: new Map(raw.dogma_attributes.map((entry) => [entry.attribute_id, entry.value])),
  };
}
