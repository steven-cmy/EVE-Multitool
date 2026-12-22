/**
 * 物品清单解析器的登记处：估价模块在启动时登记它的多格式解析（物品清单、EFT 配装、资产列表、合同、击杀报告…），
 * 别的模块（市场的快捷栏导入）通过这里使用，不直接依赖估价模块。
 */
export interface ParsedItemList {
  entries: { typeId: number; qty: number }[];
  unrecognized: string[];
}

export type ItemListParser = (text: string) => Promise<ParsedItemList>;

let parser: ItemListParser | undefined;

export const registerItemListParser = (next: ItemListParser): void => {
  parser = next;
};

/** 没有登记（估价模块被关掉）时为 false，界面据此隐藏导入入口 */
export const hasItemListParser = (): boolean => parser !== undefined;

export const parseItemList = (text: string): Promise<ParsedItemList> => {
  if (!parser) return Promise.reject(new Error('item list parser not available'));
  return parser(text);
};
