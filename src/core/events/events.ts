/**
 * 全站事件的名字和载荷，统一在这里声明。
 * 发出方不关心谁处理；没有订阅者时（模块被关掉），界面用 `hasListeners` 把对应按钮藏起来。
 * 新增事件：在 `AppEvents` 里加一行，再由负责处理的模块在清单的 `setup` 里订阅。
 */

/** 要送去估价的一个物品条目 */
export interface PendingAppraisalItem {
  typeID?: number;
  name: string;
  quantity: number;
}

export interface AppEvents {
  /** 把一组物品送去估价页（装配、工业等发出，估价模块处理） */
  'items:appraise': { items: PendingAppraisalItem[] };
}

export type AppEventName = keyof AppEvents;
