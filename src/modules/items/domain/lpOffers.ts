import type { LpOffer } from '@/core/backend/loyalty';

/** 条件完全相同的兑换合并成一行，列出所有提供它的军团 */
export interface LpRow {
  key: string;
  quantity: number;
  lpCost: number;
  iskCost: number;
  akCost: number;
  requiredItems: LpOffer['requiredItems'];
  corporationIds: number[];
}

export function mergeLpOffers(offers: readonly LpOffer[]): LpRow[] {
  const rows = new Map<string, LpRow>();
  for (const offer of offers) {
    const requiredItems = [...offer.requiredItems].sort((a, b) => a.typeId - b.typeId || a.quantity - b.quantity);
    const key = [
      offer.quantity,
      offer.lpCost,
      offer.iskCost,
      offer.akCost,
      ...requiredItems.map((item) => `${item.typeId}x${item.quantity}`),
    ].join('|');
    const row = rows.get(key);
    if (!row) {
      rows.set(key, {
        key,
        quantity: offer.quantity,
        lpCost: offer.lpCost,
        iskCost: offer.iskCost,
        akCost: offer.akCost,
        requiredItems,
        corporationIds: [offer.corporationId],
      });
    } else if (!row.corporationIds.includes(offer.corporationId)) {
      row.corporationIds.push(offer.corporationId);
    }
  }
  return [...rows.values()].sort((a, b) => a.lpCost - b.lpCost || a.iskCost - b.iskCost || a.quantity - b.quantity);
}
