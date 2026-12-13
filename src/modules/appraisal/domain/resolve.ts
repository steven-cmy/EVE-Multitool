import type { KillmailSection } from './formats';
import type { ParsedLine } from './parse';

export interface ResolvedItem {
  typeID: number;
  quantity: number;
  /** 击杀报告里的段，其余格式没有 */
  section?: KillmailSection;
  /** 合同里的蓝图副本；流程数只用于显示，价格按每份副本 */
  bpc?: boolean;
  bpcRuns?: number;
  bpcMe?: number;
  /** 合同详情列明确是原版蓝图 */
  bpo?: boolean;
}

/** 装满一个装备的弹药发数：容量 ÷ 单发体积，向下取整；缺数据返回 undefined */
export const fullLoadCount = (capacity?: number, volume?: number): number | undefined => {
  if (!capacity || !volume || capacity <= 0 || volume <= 0) {
    return undefined;
  }
  const count = Math.floor(capacity / volume + 1e-9);
  return count > 0 ? count : undefined;
};

export type TypeVolumes = (typeID: number) => Promise<{ capacity?: number; volume?: number } | undefined>;

/**
 * 把解析出的行匹配成 typeID；名称查询方式由调用方给（同名只查一次）。
 * `getVolumes` 给出来，没写数量的「装备,弹药」行里弹药按装满算；缺容量/体积数据时按 1 发。
 */
export async function resolveLines(
  lines: ParsedLine[],
  findType: (name: string) => Promise<number | undefined>,
  getVolumes?: TypeVolumes,
): Promise<{ items: ResolvedItem[]; unrecognized: string[] }> {
  const items: ResolvedItem[] = [];
  const unrecognized: string[] = [];
  const cache = new Map<string, number | undefined>();

  const find = async (name: string) => {
    const key = name.toLowerCase();
    if (!cache.has(key)) {
      cache.set(key, await findType(name));
    }
    return cache.get(key);
  };

  for (const line of lines) {
    const wholeID = line.whole ? await find(line.whole) : undefined;
    if (wholeID !== undefined) {
      items.push({ typeID: wholeID, quantity: 1 });
      continue;
    }

    const typeID = line.error || !line.name ? undefined : await find(line.name);
    if (typeID === undefined) {
      unrecognized.push(line.raw);
      continue;
    }
    const quantity = line.quantity ?? 1;
    items.push({
      typeID,
      quantity,
      ...(line.section && { section: line.section }),
      ...(line.bpc && { bpc: true, bpcRuns: line.bpcRuns, bpcMe: line.bpcMe }),
      ...(line.bpo && { bpo: true }),
    });

    if (line.charge) {
      const chargeID = await find(line.charge);
      if (chargeID === undefined) {
        unrecognized.push(line.charge);
      } else {
        let chargeQuantity = quantity;
        if (line.fillCharge && getVolumes) {
          const [module, charge] = await Promise.all([getVolumes(typeID), getVolumes(chargeID)]);
          chargeQuantity = (fullLoadCount(module?.capacity, charge?.volume) ?? 1) * quantity;
        }
        items.push({ typeID: chargeID, quantity: chargeQuantity });
      }
    }
  }

  return { items, unrecognized };
}
