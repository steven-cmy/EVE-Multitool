import type { Component } from 'vue';
import type { SdeType } from '@/core/sde';

/**
 * 物品详情页的标签页注册表。
 *
 * 加一个标签 = 新建一个组件文件 + 在下面的 TYPE_TABS 里加一行；
 * 组件只接收 `type`（和已解析好的 `context`），自己负责按需加载数据。
 * 标签内容只在点开时才挂载（n-tabs 默认 display-directive="if"），所以不会产生多余请求。
 */
export interface TypeTabContext {
  type: SdeType;
  /** 物品所属分类，由 useTypeTabs 解析好再传入（解析失败时为 undefined） */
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

type TabFlags = Awaited<ReturnType<typeof import('@/core/sde/relations').getTypeTabFlags>>;

/**
 * 用构建时生成的 type-flags.json（几十 KB）判断标签是否有内容。
 * 索引读不到时不能悄悄隐藏标签（用户会以为物品没有这项内容），所以退化为显示，
 * 标签内容里会给出明确的错误和重试按钮。
 */
const byFlags = async (typeID: number, pick: (flags: TabFlags) => boolean): Promise<boolean> => {
  try {
    const { getTypeTabFlags } = await import('@/core/sde/relations');
    return pick(await getTypeTabFlags(typeID));
  } catch (error) {
    console.error('[type tabs] cannot read type-flags.json, showing the tab anyway:', error);
    return true;
  }
};

import { isPiCategory } from '@/modules/pi/domain/entry';
import { miningEntryKind } from '@/modules/mining/domain/entry';

export const TYPE_TABS: TypeTabDef[] = [
  {
    key: 'usedBy',
    labelKey: 'types.tabs.usedBy',
    component: () => import('./UsedByTab.vue'),
    supported: (ctx) => ctx.type.published && byFlags(ctx.type.typeID, (flags) => flags.usedBy),
  },
  {
    key: 'usedWith',
    labelKey: 'types.tabs.usedWith',
    component: () => import('./UsedWithTab.vue'),
    supported: (ctx) =>
      ctx.type.published &&
      (ctx.categoryID === SHIP_CATEGORY || ctx.categoryID === MODULE_CATEGORY) &&
      byFlags(ctx.type.typeID, (flags) => flags.usedWith),
  },
  {
    key: 'industry',
    labelKey: 'types.tabs.industry',
    component: () => import('@/modules/industry/ui/typeTabs/IndustryTab.vue'),
    supported: (ctx) =>
      ctx.categoryID !== BLUEPRINT_CATEGORY &&
      byFlags(ctx.type.typeID, (flags) => flags.manufacturing || flags.reaction),
  },
  {
    key: 'process',
    labelKey: 'types.tabs.process',
    component: () => import('@/modules/industry/ui/typeTabs/ProcessTab.vue'),
    supported: (ctx) => ctx.categoryID === BLUEPRINT_CATEGORY,
  },
  {
    key: 'pi',
    labelKey: 'types.tabs.pi',
    component: () => import('@/modules/pi/ui/PiTab.vue'),
    supported: (ctx) => ctx.type.published && isPiCategory(ctx.categoryID),
  },
  {
    key: 'mine',
    labelKey: 'types.tabs.mine',
    component: () => import('@/modules/mining/ui/MineTab.vue'),
    supported: (ctx) =>
      ctx.type.published && miningEntryKind(ctx.categoryID, ctx.type.groupID) !== undefined,
  },
];
