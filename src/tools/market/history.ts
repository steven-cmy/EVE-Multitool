import type { HistoryEntry } from '@/api/market/source';

const DAY_MS = 86_400_000;

const isoDate = (time: number): string => new Date(time).toISOString().slice(0, 10);

/**
 * 把行情历史补齐成连续日期；没有交易的日子用 0 填充，
 * 这样图表不会跳过这些日期。
 */
export function fillHistoryGaps(
  entries: HistoryEntry[],
  range: '30' | '90' | 'all',
): HistoryEntry[] {
  if (entries.length === 0) {
    return [];
  }
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const byDate = new Map(sorted.map((entry) => [entry.date, entry]));
  const last = new Date(`${sorted[sorted.length - 1]!.date}T00:00:00Z`).getTime();
  const first = new Date(`${sorted[0]!.date}T00:00:00Z`).getTime();
  const start = range === 'all' ? first : last - (range === '30' ? 29 : 89) * DAY_MS;
  const days = Math.max(0, Math.round((last - start) / DAY_MS));

  return Array.from({ length: days + 1 }, (_, index) => {
    const date = isoDate(start + index * DAY_MS);
    return (
      byDate.get(date) ?? {
        date,
        average: 0,
        highest: 0,
        lowest: 0,
        volume: 0,
        orderCount: 0,
      }
    );
  });
}
