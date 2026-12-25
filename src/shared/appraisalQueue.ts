
/** 跨页面传递“待估价”条目；只放 sessionStorage，刷新后不保留。 */
const KEY = 'appraisal-pending';

import type { PendingAppraisalItem } from '@/core/events/events';

export type { PendingAppraisalItem };

export function setPendingAppraisal(items: PendingAppraisalItem[]): void {
  if (typeof sessionStorage === 'undefined' || items.length === 0) {
    return;
  }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // 忽略存储失败
  }
}

export function takePendingAppraisal(): PendingAppraisalItem[] {
  if (typeof sessionStorage === 'undefined') {
    return [];
  }
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as PendingAppraisalItem[];
    return Array.isArray(parsed)
      ? parsed.filter((item) => item && typeof item.name === 'string' && item.quantity > 0)
      : [];
  } catch {
    return [];
  }
}

/**
 * 估价款目在估价页文本框里的一行。蓝图写成游戏里合同物品的格式（名称、数量、类型、分类、详情），
 * 估价页从详情列认出副本、流程数和材料效率。
 */
export function appraisalLine({ name, quantity, copy, original }: PendingAppraisalItem): string {
  const contract = (details: string) => [name, quantity, '', '', details].join('\t');
  if (copy) {
    const { runs = 1, me = 0, te = 0 } = copy;
    return contract(
      `BLUEPRINT COPY - Runs: ${runs} - Material Level: ${me} - Productivity Level: ${te}`,
    );
  }
  return original ? contract('ORIGINAL BLUEPRINT') : `${name} x${quantity}`;
}
