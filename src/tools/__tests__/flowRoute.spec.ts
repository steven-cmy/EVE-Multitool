import { describe, expect, it } from 'vitest';
import { columnLanes, routeEdge } from '../flowRoute';

const geometry = { cardWidth: 100, gapX: 40, headerHeight: 20, laneMargin: 10 };

describe('flowRoute', () => {
  it('相邻列保持单段曲线', () => {
    const d = routeEdge({ column: 0, y: 50 }, { column: 1, y: 80 }, [[], []], geometry);
    expect(d.startsWith('M100 50 C')).toBe(true);
    expect(d.endsWith('140 80')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(1);
  });

  it('车道落在卡片之间的空隙或列的上下方，不会落进卡片里', () => {
    const boxes = [
      { top: 30, bottom: 80 },
      { top: 90, bottom: 140 },
    ];
    const lanes = columnLanes(boxes, geometry);
    for (const lane of lanes) expect(boxes.some((box) => lane > box.top && lane < box.bottom)).toBe(false);
    expect(lanes).toContain(85);
    expect(lanes).toContain(145);
  });

  it('跨列连线经过中间列的空隙，起止端点不变', () => {
    const boxes = [[], [{ top: 30, bottom: 80 }, { top: 90, bottom: 140 }], []];
    // 起终点连线在中间列正好穿过卡片（y≈55）
    const d = routeEdge({ column: 0, y: 50 }, { column: 3, y: 60 }, [[], boxes[1]!, [{ top: 30, bottom: 80 }], []], geometry);
    expect(d.startsWith('M100 50 ')).toBe(true);
    expect(d.endsWith('420 60')).toBe(true);
    const horizontals = [...d.matchAll(/L[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(horizontals).toHaveLength(2);
    expect(horizontals[0]).not.toBeGreaterThan(30);
    for (const y of horizontals) expect(y > 30 && y < 80).toBe(false);
  });
});
