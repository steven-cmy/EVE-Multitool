/** 进星系后在后台先下载哪些模型（纯函数） */
import { distance, type Vec3 } from '@/shared/orbit/camera';

export interface PreloadItem {
  /** 同款只下一次：船体加贴图，或天体的花纹 */
  key: string;
  kind: 'gate' | 'station' | 'planet' | 'star' | 'belt' | 'moon';
  position: Vec3;
  /** 路线从这里出去 */
  onward: boolean;
}

const RANK = { gate: 1, station: 2, planet: 3, star: 3, belt: 4, moon: 5 } as const;
const rankOf = ({ kind, onward }: PreloadItem) => (onward ? 0 : RANK[kind]);

/** 路线的下一座星门、其余星门、空间站、行星和恒星、小行星带、卫星；同一类从近到远，同款只留最前面的 */
export function preloadOrder<T extends PreloadItem>(items: readonly T[], center: Vec3): T[] {
  const keys = new Set<string>();
  return items
    .map((item) => ({ item, rank: rankOf(item), away: distance(item.position, center) }))
    .sort((a, b) => a.rank - b.rank || a.away - b.away)
    .flatMap(({ item }) => {
      if (keys.has(item.key)) return [];
      keys.add(item.key);
      return [item];
    });
}
