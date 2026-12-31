import type { Component } from 'vue';
import type { SdeType } from '@/core/sde';

/**
 * 物品详情页的标签页注册表。
 *
 * 各模块在自己的清单（manifest）里用 `typeTabs` 登记标签，物品详情页只读这里，
 * 不认识任何具体模块：关掉一个模块，它的标签就不会出现。
 * 组件只接收 `type`（和已解析好的 `context`），自己负责按需加载数据；
 * 标签内容只在点开时才挂载（n-tabs 默认 display-directive="if"），所以不会产生多余请求。
 */
export interface TypeTabContext {
  type: SdeType;
  /** 物品所属分类，由详情页解析好再传入（解析失败时为 undefined） */
  categoryID?: number;
  /** 设置里打开了“显示未发布的物品和属性” */
  showUnpublished?: boolean;
}

export interface TypeTabDef {
  /** 标签键，也用作 n-tab-pane 的 name */
  key: string;
  /** 以前用过的键：地址里写着旧键的照样打开这个标签 */
  aliases?: readonly string[];
  /** i18n 键 */
  labelKey: string;
  /** 排序：数字小的在前；同数字按登记顺序 */
  order: number;
  /** 异步加载组件，保证未打开的标签不会进入首屏 */
  component: () => Promise<{ default: Component }>;
  /** 没有指定标签时，打开物品先停在这个标签（默认停在描述） */
  primary?: boolean;
  /**
   * 是否为这个物品显示该标签。只允许用已有的内存数据或体积很小的索引判断，
   * 不要在这里发起大请求。
   */
  supported: (ctx: TypeTabContext) => boolean | Promise<boolean>;
}

export const SHIP_CATEGORY = 6;
export const MODULE_CATEGORY = 7;
export const BLUEPRINT_CATEGORY = 9;
export const SKILL_CATEGORY = 16;

type TabFlags = Awaited<ReturnType<typeof import('@/core/sde/relations').getTypeTabFlags>>;

/**
 * 用构建时生成的 type-flags.json（几十 KB）判断标签是否有内容。
 * 索引读不到时不能悄悄隐藏标签（用户会以为物品没有这项内容），所以退化为显示，
 * 标签内容里会给出明确的错误和重试按钮。
 */
export const byFlags = async (typeID: number, pick: (flags: TabFlags) => boolean): Promise<boolean> => {
  try {
    const { getTypeTabFlags } = await import('@/core/sde/relations');
    return pick(await getTypeTabFlags(typeID));
  } catch (error) {
    console.error('[type tabs] cannot read type-flags.json, showing the tab anyway:', error);
    return true;
  }
};

const registered = new Map<string, TypeTabDef>();

/** 登记标签；同一个键重复登记会覆盖（热更新时模块清单会被重新执行） */
export const registerTypeTabs = (defs: readonly TypeTabDef[]): void => {
  for (const def of defs) registered.set(def.key, def);
};

/** 取消登记（模块被关掉时） */
export const unregisterTypeTabs = (keys: readonly string[]): void => {
  for (const key of keys) registered.delete(key);
};

/** 地址里写的标签键 → 现在的键；不认识的原样返回（描述、属性等不在注册表里） */
export const currentTabKey = (key: string): string =>
  [...registered.values()].find((def) => def.aliases?.includes(key))?.key ?? key;

/** 当前登记的标签，按 order 排序 */
export const getTypeTabs = (): TypeTabDef[] =>
  [...registered.values()].sort((a, b) => a.order - b.order);
