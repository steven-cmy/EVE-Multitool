import { describe, expect, it } from 'vitest';
import {
  RING,
  annularSector,
  gaugeArc,
  hardpointLayout,
  placeSlot,
  polar,
  rackMarkPlacement,
  tileMarks,
  tileShape,
} from '../ringGeometry';

const loki = { high: 8, medium: 5, low: 4, rig: 3, subsystem: 4 };
const hecate = { high: 6, medium: 4, low: 4, rig: 3, mode: 3 };

/** 和截图量出的值相差多少 */
const off = (actual: number, measured: number) => Math.abs(actual - measured);

describe('ringGeometry', () => {
  it('装备格、弹药小格、图标和记号都落在半透明环内', () => {
    const shape = tileShape();
    expect(shape.inner).toBeGreaterThan(RING.BAND_INNER);
    expect(shape.outer).toBeLessThan(shape.ammoInner);
    expect(shape.ammoOuter).toBeLessThanOrEqual(RING.TRACK_OUTER);
    // 改装件和高中低槽同一圈
    expect(placeSlot('rig', 0, loki).radius).toBe(shape.radius);
    for (const [radius, size] of [
      [RING.TILE_R, RING.TILE_ICON],
      [RING.GROUP_R, RING.GROUP],
      [RING.MARK_R, RING.MARK],
      [RING.MODE_R, RING.MODE_D],
    ] as const) {
      expect(radius - size / 2).toBeGreaterThan(RING.BAND_INNER);
      expect(radius + size / 2).toBeLessThan(RING.TRACK_OUTER);
    }
  });

  it('资源弧和硬点都落在黑圈内', () => {
    expect(RING.GAUGE_IN).toBeGreaterThan(RING.TRACK_OUTER);
    expect(RING.TICK_SHORT).toBeLessThan(RING.GAUGE_OUT);
    expect(RING.TICK_LONG).toBeLessThan(1);
    expect(RING.HP_DOT_R - RING.HP_DOT / 2).toBeGreaterThan(RING.TRACK_OUTER);
    expect(RING.HP_DOT_R + RING.HP_DOT / 2).toBeLessThan(1);
  });

  it('大小和游戏截图测量值吻合（外圈半径 362.5 像素的截图）', () => {
    const R = 362.5;
    const shape = tileShape();
    expect(off(shape.inner * R, 273)).toBeLessThan(1.5);
    expect(off(shape.outer * R, 326.5)).toBeLessThan(1.5);
    expect(off(RING.TILE_ICON * R, 60.25)).toBeLessThan(0.5);
    expect(off(RING.EMPTY_ICON * R, 60.25)).toBeLessThan(0.5);
    expect(off(RING.GROUP * R, 20)).toBeLessThan(0.5);
    // 贴图四周留空，图形占 3/4
    expect(off(RING.MARK * 0.75 * R, 20.5)).toBeLessThan(0.5);
    expect(off(RING.HP_ICON * R, 17.5)).toBeLessThan(0.5);
    expect(off(RING.HP_DOT * R, 11.5)).toBeLessThan(0.5);
    expect(off(RING.GAUGE_IN * R, 339)).toBeLessThan(1);
    expect(off(RING.GAUGE_OUT * R, 354.5)).toBeLessThan(1);
    expect(off(RING.TICK_LONG * R, 357)).toBeLessThan(1);
  });

  it('格子是扇环，相邻格之间留空隙，弹药小格比格子略宽但不碰到下一格', () => {
    const shape = tileShape();
    expect(shape.span).toBeLessThan(RING.TILE_PITCH);
    expect(shape.ammoSpan).toBeGreaterThan(shape.span);
    expect(shape.ammoSpan).toBeLessThan(RING.TILE_PITCH);
    // 扇环路径：两段圆弧（A 命令）+ 两条直线侧边
    const d = annularSector(-5, 5, shape.inner, shape.outer);
    expect(d.match(/A /g)).toHaveLength(2);
    expect(d.match(/L /g)).toHaveLength(1);
  });

  it('每组 8 格夹在两侧的记号之间，不和记号重叠', () => {
    const half = tileShape().span / 2;
    const mark = (((RING.MARK * 0.75) / 2 / RING.MARK_R) * 180) / Math.PI;
    const starts = [
      rackMarkPlacement('high').angle,
      rackMarkPlacement('medium').angle,
      rackMarkPlacement('low').angle,
      225,
    ];
    (['high', 'medium', 'low'] as const).forEach((rack, i) => {
      expect(placeSlot(rack, 0, loki).angle - half).toBeGreaterThan(starts[i]! + mark);
      expect(placeSlot(rack, 7, loki).angle + half).toBeLessThan(
        starts[i + 1]! - (i < 2 ? mark : 0),
      );
    });
  });

  it('角度和游戏截图测量值吻合（±0.5°）', () => {
    // 恶狼级、战鹰级截图：高槽首格、中槽首格、低槽首末格、改装件
    expect(off(placeSlot('high', 0, loki).angle, -35)).toBeLessThan(0.5);
    expect(off(placeSlot('high', 4, loki).angle, 6)).toBeLessThan(0.5);
    expect(off(placeSlot('medium', 0, loki).angle, 54.05)).toBeLessThan(0.5);
    expect(off(placeSlot('medium', 7, loki).angle, 125.6)).toBeLessThan(0.5);
    expect(off(placeSlot('low', 0, loki).angle, 142.65)).toBeLessThan(0.5);
    expect(off(placeSlot('low', 7, loki).angle, 214.5)).toBeLessThan(0.5);
    [307.5, 297.4, 286.9].forEach((angle, i) =>
      expect(off(placeSlot('rig', i, loki).angle, angle)).toBeLessThan(0.5),
    );
    [271, 258.3, 245.5, 232.8].forEach((angle, i) =>
      expect(off(placeSlot('subsystem', i, loki).angle, angle)).toBeLessThan(0.5),
    );
    // Hecate 模式：261.4 / 251.7 / 242.7°
    [261.4, 251.7, 242.7].forEach((angle, i) =>
      expect(off(placeSlot('mode', i, hecate).angle, angle)).toBeLessThan(1),
    );
  });

  it('子系统和模式都在改装件下方，不和改装件重叠', () => {
    const lowestRig = placeSlot('rig', 2, loki).angle;
    expect(placeSlot('subsystem', 0, loki).angle).toBeLessThan(lowestRig - RING.TILE_PITCH);
    expect(placeSlot('mode', 0, hecate).angle).toBeLessThan(lowestRig - RING.TILE_PITCH);
  });

  it('图标不随格子旋转', () => {
    for (const rack of ['high', 'medium', 'low'] as const) {
      const place = placeSlot(rack, 2, loki);
      expect(place.turn + place.iconTurn).toBeCloseTo(0, 9);
    }
  });

  it('建筑的服务槽在圆环正下方排成一行，左右对称、互不重叠', () => {
    const counts = { high: 8, medium: 8, low: 6, rig: 3, service: 3 };
    const points = Array.from({ length: RING.SERVICE_SLOTS }, (_, index) => {
      const { angle, radius } = placeSlot('service', index, counts);
      return polar(angle, radius);
    });
    for (let n = 1; n < points.length; n++) {
      expect(points[n]!.x - points[n - 1]!.x).toBeGreaterThan(RING.SERVICE);
      expect(points[n]!.y).toBeCloseTo(points[0]!.y, 9);
    }
    expect(points[0]!.x).toBeCloseTo(-points[points.length - 1]!.x, 9);
    expect(points[0]!.y - RING.SERVICE / 2).toBeGreaterThan(1);
    expect(RING.SERVICE_TITLE_Y).toBeGreaterThan(points[0]!.y + RING.SERVICE / 2);
  });

  it('四角记号和开启标记落在格子里', () => {
    const shape = tileShape();
    const { corners, tab } = tileMarks(shape);
    expect(corners).toHaveLength(4);
    for (const d of [...corners, tab]) {
      const points = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [
        Number(x),
        Number(y),
      ]);
      for (const [x, y] of points) {
        const radius = Math.hypot(x!, y!);
        const angle = (Math.atan2(x!, -y!) * 180) / Math.PI;
        expect(radius).toBeGreaterThan(shape.inner - 1e-3);
        expect(radius).toBeLessThan(shape.outer + 1e-3);
        expect(Math.abs(angle)).toBeLessThan(shape.span / 2);
      }
    }
  });

  it('资源弧和硬点的角度和截图吻合', () => {
    // 截图里剩余 CPU 152.1/562.5、电网 90.8/875：弧亮到 102.25° 和 175.5°
    const lit = (key: 'cpu' | 'power', left: number, total: number) => {
      const { from, to } = gaugeArc(key);
      return from + (to - from) * (1 - left / total);
    };
    expect(off(lit('cpu', 152.1, 562.5), 102.25)).toBeLessThan(0.5);
    expect(off(lit('power', 90.8, 875), 175.5)).toBeLessThan(0.5);
    expect(off(gaugeArc('calibration').from, 312.9)).toBeLessThan(0.5);
    expect(off(gaugeArc('calibration').to, 282.5)).toBeLessThan(0.5);
    const turret = hardpointLayout('turret');
    expect(off(turret.icon, -43.2)).toBeLessThan(0.5);
    [-38.6, -35.6, -32.6, -29.7].forEach((angle, i) =>
      expect(off(turret.dot(i), angle)).toBeLessThan(0.5),
    );
    const launcher = hardpointLayout('launcher');
    expect(off(launcher.icon, 45.2)).toBeLessThan(0.5);
    [40.45, 37.25].forEach((angle, i) => expect(off(launcher.dot(i), angle)).toBeLessThan(0.5));
  });
});
