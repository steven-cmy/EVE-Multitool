import type { ParsedLine } from '../modules/appraisal/domain/parse';

/** 跨页面传递“待估价”条目；只放 sessionStorage，刷新后不保留。 */
const KEY = 'appraisal-pending';

export interface PendingAppraisalItem {
  typeID?: number;
  name: string;
  quantity: number;
}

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

/** 把估价款目转成估价页 textarea 能解析的文本。 */
export function appraisalLines(items: PendingAppraisalItem[]): ParsedLine[] {
  return items.map((item) => ({
    raw: `${item.name} x${item.quantity}`,
    name: item.name,
    quantity: item.quantity,
  }));
}
