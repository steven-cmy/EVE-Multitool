import type { Component } from 'vue';
import type { SdeType } from '@/api/sde';

/**
 * 物品详情页的标签页注册表。
 *
 * 加一个标签 = 新建一个组件文件 + 在下面的 TYPE_TABS 里加一行；
 * 组件只接收 `type`（和已解析好的 `context`），自己负责按需加载数据。
 * 标签内容只在点开时才挂载（见 TypeTabs.vue 的 display-directive="if"），所以不会产生多余请求。
 */
export interface TypeTabContext {
  type: SdeType;
  /** 物品所属分类，由 TypeTabs 解析好再传入（解析失败时为 undefined） */
  categoryID?: number;
}

export interface TypeTabDef {
  /** 标签键，也用作 n-tab-pane 的 name */
  key: string;
  /** i18n 键 */
  labelKey: string;
  /** 异步加载组件，保证未打开的标签不会进入首屏 */
  component: () => Promise<{ default: Component }>;
  /**
   * 是否为这个物品显示该标签。只允许用已有的内存数据或体积很小的索引判断，
   * 不要在这里发起大请求。
   */
  supported: (ctx: TypeTabContext) => boolean | Promise<boolean>;
}

const SHIP_CATEGORY = 6;
const MODULE_CATEGORY = 7;
const BLUEPRINT_CATEGORY = 9;

export const TYPE_TABS: TypeTabDef[] = [
  {
    key: 'usedBy',
    labelKey: 'types.tabs.usedBy',
    component: () => import('./UsedByTab.vue'),
    supported: (ctx) => ctx.type.published,
  },
  {
    key: 'usedWith',
    labelKey: 'types.tabs.usedWith',
    component: () => import('./UsedWithTab.vue'),
    supported: (ctx) =>
      ctx.type.published &&
      (ctx.categoryID === SHIP_CATEGORY || ctx.categoryID === MODULE_CATEGORY),
  },
  {
    key: 'industry',
    labelKey: 'types.tabs.industry',
    component: () => import('./IndustryTab.vue'),
    supported: async (ctx) => {
      if (ctx.categoryID === BLUEPRINT_CATEGORY) {
        return false;
      }
      const { getIndustrySupport } = await import('@/api/sde/relations');
      const support = await getIndustrySupport(ctx.type.typeID);
      return support.manufacturing || support.reaction;
    },
  },
  {
    key: 'process',
    labelKey: 'types.tabs.process',
    component: () => import('./ProcessTab.vue'),
    supported: (ctx) => ctx.categoryID === BLUEPRINT_CATEGORY,
  },
];
