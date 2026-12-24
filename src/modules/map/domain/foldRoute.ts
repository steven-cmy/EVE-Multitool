import type { MapSystem } from '@/shared/route/types';

export interface RouteLine {
  key: string;
  /** 第几跳到这里，起点是 0 */
  index: number;
  system?: MapSystem;
  stop?: boolean;
  /** 折叠了几个星系；有它时没有 system */
  count?: number;
}

/** 路线列表：stops（起点、途经点、终点，按顺序）留着，中间经过的星系并成一行；expanded 时全部列出 */
export function foldRoute(
  route: readonly MapSystem[],
  stops: readonly number[],
  expanded = false,
): RouteLine[] {
  const lines: RouteLine[] = [];
  let next = 0;
  let skipped = 0;
  const flush = (index: number) => {
    if (skipped) lines.push({ key: `gap-${index}`, index, count: skipped });
    skipped = 0;
  };
  route.forEach((system, index) => {
    // 走不通时路线停在半路，最后到达的那个也要列出来
    const stop = system.id === stops[next];
    if (stop) next++;
    if (!stop && !expanded && index < route.length - 1) {
      skipped++;
      return;
    }
    flush(index);
    lines.push({ key: `${index}-${system.id}`, index, system, stop });
  });
  return lines;
}
