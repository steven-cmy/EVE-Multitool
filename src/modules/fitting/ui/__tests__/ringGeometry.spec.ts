import { describe, expect, it } from 'vitest';
import {
  chargePlacement,
  tileIconSize,
  RING,
  annularSector,
  bandInner,
  frameRadius,
  gaugeArc,
  hardpointLayout,
  placeSlot,
  tileMarks,
  tilePitch,
  tileRadius,
  tileShape,
} from '../ringGeometry';

const loki = { high: 8, medium: 5, low: 4, rig: 3, subsystem: 4 };
const hecate = { high: 6, medium: 4, low: 4, rig: 3, mode: 3 };

describe('ringGeometry', () => {
  it('装备格和弹药小格（扇环）完整落在环带内', () => {
    const shape = tileShape();
    expect(shape.ammoOuter).toBeLessThanOrEqual(RING.AMMO_OUTER + 1e-9);
    expect(shape.ammoInner - shape.outer).toBeCloseTo(RING.AMMO_GAP, 9);
    expect(shape.outer - shape.inner).toBeCloseTo(RING.TILE_H, 9);
    // 扇环离圆心最近的是内弧
    expect(shape.inner).toBeGreaterThan(bandInner());
    // 改装件和高中低槽同一圈；模式按钮在环带里
    expect(placeSlot('rig', 0, loki).radius).toBe(tileShape().radius);
    expect(frameRadius() - RING.FRAME / 2).toBeGreaterThan(bandInner());
  });

  it('格子是扇环、紧密排列：相邻格只隔一条窄缝', () => {
    const shape = tileShape();
    const seam = (((shape.pitch - shape.span) * Math.PI) / 180) * shape.radius;
    expect(seam).toBeCloseTo(RING.TILE_SEAM, 9);
    expect(shape.span).toBeLessThan(shape.pitch);
    expect(shape.ammoSpan).toBeLessThan(shape.span);
    // 扇环路径：两段圆弧（A 命令）+ 两条直线侧边
    const d = annularSector(-5, 5, shape.inner, shape.outer);
    expect(d.match(/A /g)).toHaveLength(2);
    expect(d.match(/L /g)).toHaveLength(1);
  });

  it('每个象限 8 格不越过象限边界，相邻格不重叠', () => {
    const arc = ((tilePitch() * Math.PI) / 180) * tileRadius();
    expect(arc).toBeGreaterThan(RING.TILE_W);
    const last = placeSlot('high', 7, loki).angle;
    expect(last + tilePitch() / 2).toBeLessThan(45);
    expect(placeSlot('high', 0, loki).angle).toBeCloseTo(-last, 6);
  });

  it('角度和游戏截图测量值吻合（±3°）', () => {
    // Vargur：高槽首格 -39.2°，中槽首格 53.8°，低槽首格 145.6°，改装件 305.4/295.3/285°
    expect(Math.abs(placeSlot('high', 0, loki).angle + 39.2)).toBeLessThan(3);
    expect(Math.abs(placeSlot('medium', 0, loki).angle - 53.8)).toBeLessThan(3);
    expect(Math.abs(placeSlot('low', 0, loki).angle - 145.6)).toBeLessThan(3);
    [305.4, 295.3, 285].forEach((angle, i) =>
      expect(Math.abs(placeSlot('rig', i, loki).angle - angle)).toBeLessThan(3),
    );
    // Loki 子系统：271.9 / 260 / 247.6 / 234°
    [271.9, 260, 247.6, 234].forEach((angle, i) =>
      expect(Math.abs(placeSlot('subsystem', i, loki).angle - angle)).toBeLessThan(3),
    );
    // Hecate 模式：261.4 / 251.7 / 242.7°
    [261.4, 251.7, 242.7].forEach((angle, i) =>
      expect(Math.abs(placeSlot('mode', i, hecate).angle - angle)).toBeLessThan(3),
    );
  });

  it('子系统和模式都在改装件下方，不和改装件重叠', () => {
    const lowestRig = placeSlot('rig', 2, loki).angle;
    expect(placeSlot('subsystem', 0, loki).angle).toBeLessThan(lowestRig - tilePitch() / 2);
    expect(placeSlot('mode', 0, hecate).angle).toBeLessThan(lowestRig - tilePitch() / 2);
  });

  it('装备图标比格子大，弹药图标在格子内圈、不和格子重叠', () => {
    const shape = tileShape();
    expect(tileIconSize()).toBeGreaterThan(RING.TILE_W);
    const charge = chargePlacement();
    expect(charge.radius + charge.size / 2).toBeCloseTo(shape.inner - RING.CHARGE_GAP, 6);
    expect(charge.radius - charge.size / 2).toBeGreaterThan(0.6);
  });

  it('图标不随格子旋转', () => {
    for (const rack of ['high', 'medium', 'low'] as const) {
      const place = placeSlot(rack, 2, loki);
      expect(place.turn + place.iconTurn).toBeCloseTo(0, 9);
    }
  });

  it('建筑的服务槽从左到右排在环带内侧，8 个也互不重叠', () => {
    const counts = { high: 8, medium: 8, low: 6, rig: 3, service: 8 };
    const places = Array.from({ length: 8 }, (_, index) => placeSlot('service', index, counts));
    const points = places.map(({ angle, radius }) => {
      const a = (angle * Math.PI) / 180;
      return [radius * Math.sin(a), -radius * Math.cos(a)] as const;
    });
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i]!;
      const [px, py] = points[i - 1]!;
      expect(x).toBeGreaterThan(px);
      expect(Math.hypot(x - px, y - py)).toBeGreaterThan(RING.SERVICE);
    }
    expect(RING.SERVICE_R + RING.SERVICE / 2).toBeLessThan(bandInner());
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

  it('资源弧和硬点的角度和截图吻合（±3°）', () => {
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(3);
    // Vargur：电网 137.7° → 91.5°，CPU 137.7° → 181.5°；校准值按客户端刻度图 312.85° → 282.47°
    near(gaugeArc('power').from, 137.7);
    near(gaugeArc('power').to, 91.5);
    near(gaugeArc('cpu').to, 181.5);
    near(gaugeArc('calibration').from, 312.2);
    near(gaugeArc('calibration').to, 282.5);
    // 炮台图标 −45.5°，点阵 −40.6 / −37.6 / −34.7 / −31.7°；发射器图标 45.2°
    const turret = hardpointLayout('turret');
    near(turret.icon, -45.5);
    [-40.6, -37.6, -34.7, -31.7].forEach((angle, i) => near(turret.dot(i), angle));
    near(hardpointLayout('launcher').icon, 45.2);
    expect(hardpointLayout('launcher').dot(0)).toBeLessThan(45);
  });
});
