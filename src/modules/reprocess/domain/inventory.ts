/**
 * 粘贴库存的精炼计算（纯函数，无网络）。
 *
 * 流程：同一物品先合并数量 → splitPortions 拆成整份与剩余 → 整批取整算产出 → 跨行合并产出 → 估价。
 * 不足一份的剩余不精炼，也不计入“直接卖出”的对比基数（对比的是同一批被精炼掉的东西）。
 */
import { mergeOutputs, splitPortions, type OutputLine } from '@/shared/refining/catalog';
import type { ReprocessItem } from '@/shared/refining/data';
import { reprocessBatchOutput } from '@/shared/refining/yield';

export interface InventoryLine {
  typeID: number;
  quantity: number;
}

export interface InventoryRow {
  typeID: number;
  /** 合并后的总数量 */
  quantity: number;
  /** 不可精炼（没有材料或已淘汰）时为 undefined */
  item: ReprocessItem | undefined;
  portions: number;
  leftover: number;
  yieldRatio: number;
  /** 这一行单独精炼的产出 */
  output: OutputLine[];
  /** 被精炼掉的那部分按原价直接卖出的价值 */
  directValue: number;
}

export interface InventoryOutputLine extends OutputLine {
  unitPrice: number;
  value: number;
}

export interface InventoryResult {
  rows: InventoryRow[];
  /** 不可精炼的物品 typeID */
  unrefinable: number[];
  /** 跨行合并后的产出 */
  outputs: InventoryOutputLine[];
  /** 产出税前总价值 */
  grossValue: number;
  /** 精炼后总价值 = 税前 × (1 - 税率) */
  refinedValue: number;
  /** 被精炼部分直接卖出的总价值 */
  directValue: number;
  difference: number;
  /** 价格为 0 的物品（输入物品或产出材料），用于提示 */
  missingPrices: number[];
}

export interface InventoryOptions {
  items: ReadonlyMap<number, ReprocessItem | undefined>;
  /** 某个物品的精炼产率（残骸与矿石的口径不同，由调用方决定） */
  yieldOf: (item: ReprocessItem) => number;
  priceOf: (typeID: number) => number;
  /** 小数税率 */
  tax: number;
}

/** 同一物品的多行合并成一行（数量相加），保持首次出现的顺序 */
export function mergeInventoryLines(lines: readonly InventoryLine[]): InventoryLine[] {
  const totals = new Map<number, number>();
  for (const line of lines) {
    totals.set(line.typeID, (totals.get(line.typeID) ?? 0) + (line.quantity > 0 ? line.quantity : 0));
  }
  return [...totals].map(([typeID, quantity]) => ({ typeID, quantity }));
}

export function computeInventory(
  lines: readonly InventoryLine[],
  options: InventoryOptions,
): InventoryResult {
  const tax = Math.min(1, Math.max(0, Number.isFinite(options.tax) ? options.tax : 0));
  const rows: InventoryRow[] = [];
  const unrefinable: number[] = [];
  const missing = new Set<number>();

  for (const line of mergeInventoryLines(lines)) {
    const item = options.items.get(line.typeID);
    if (!item) {
      unrefinable.push(line.typeID);
      rows.push({
        typeID: line.typeID,
        quantity: line.quantity,
        item: undefined,
        portions: 0,
        leftover: line.quantity,
        yieldRatio: 0,
        output: [],
        directValue: 0,
      });
      continue;
    }
    const { portions, leftover } = splitPortions(line.quantity, item.portionSize);
    const yieldRatio = options.yieldOf(item);
    const unitPrice = options.priceOf(line.typeID);
    if (portions > 0 && !(unitPrice > 0)) missing.add(line.typeID);
    rows.push({
      typeID: line.typeID,
      quantity: line.quantity,
      item,
      portions,
      leftover,
      yieldRatio,
      output: reprocessBatchOutput(item.materials, yieldRatio, portions),
      directValue: portions * item.portionSize * (unitPrice > 0 ? unitPrice : 0),
    });
  }

  // 整批取整是每行各自做的；跨行只是把已取整的产出相加
  const outputs = mergeOutputs(rows.flatMap((row) => row.output))
    .filter((line) => line.quantity > 0)
    .map((line) => {
      const unitPrice = options.priceOf(line.typeID);
      if (!(unitPrice > 0)) missing.add(line.typeID);
      return { ...line, unitPrice, value: line.quantity * (unitPrice > 0 ? unitPrice : 0) };
    });

  const grossValue = outputs.reduce((sum, line) => sum + line.value, 0);
  const refinedValue = grossValue * (1 - tax);
  const directValue = rows.reduce((sum, row) => sum + row.directValue, 0);

  return {
    rows,
    unrefinable,
    outputs,
    grossValue,
    refinedValue,
    directValue,
    difference: refinedValue - directValue,
    missingPrices: [...missing],
  };
}

/** 精炼出来的东西算多少成本：矿直接卖掉的钱加上精炼税，按各自的价值分；有缺价格的就不写成本 */
export function depositCosts(inventory: InventoryResult): { typeID: number; quantity: number; cost?: number }[] {
  const total = inventory.directValue + inventory.grossValue - inventory.refinedValue;
  const known = inventory.missingPrices.length === 0 && inventory.grossValue > 0;
  return inventory.outputs.map(({ typeID, quantity, value }) => ({ typeID, quantity, cost: known ? (total * value) / inventory.grossValue : undefined }));
}
