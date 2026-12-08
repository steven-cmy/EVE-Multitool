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

/** 把解析出的行匹配成 typeID；名称查询方式由调用方给（同名只查一次） */
export async function resolveLines(
  lines: ParsedLine[],
  findType: (name: string) => Promise<number | undefined>,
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
        items.push({ typeID: chargeID, quantity });
      }
    }
  }

  return { items, unrecognized };
}
