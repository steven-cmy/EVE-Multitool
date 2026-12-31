import { describe, expect, it } from 'vitest';
import {
  cameraAxes,
  clipNear,
  compassTurn,
  depthIn,
  distance,
  focalLength,
  formatDistance,
  length,
  lensOf,
  mayCross,
  METERS_PER_AU,
  orbitPath,
  toCamera,
  toScreen,
  type Camera,
  type Vec3,
} from '@/shared/orbit/camera';

const view = { width: 800, height: 600 };
const top: Camera = { target: [0, 0, 0], yaw: 0, pitch: Math.PI / 2, distance: 1e12 };
it('罗盘的角度和北方在画面上的方向一致', () => {
  for (const yaw of [0, 0.5, -2, 5]) {
    const { right, up } = cameraAxes({ ...top, yaw });
    const angle = (Math.atan2(right[2], up[2]) * 180) / Math.PI;
    expect(compassTurn({ ...top, yaw })).toBeCloseTo(angle);
  }
});

const screen = (camera: Camera, point: Vec3) => toScreen(toCamera(camera)(point), view);

describe('相机', () => {
  it('俯视时北（+Z）朝上、西（+X）朝左，目标点在画面中心', () => {
    const [cx, cy] = screen(top, [0, 0, 0]);
    expect([cx, cy]).toEqual([400, 300]);
    const north = screen(top, [0, 0, 1e11]);
    expect(north[0]).toBeCloseTo(400);
    expect(north[1]).toBeLessThan(300);
    const west = screen(top, [1e11, 0, 0]);
    expect(west[0]).toBeLessThan(400);
    expect(west[1]).toBeCloseTo(300);
  });

  it('斜着看时上方（+Y）仍朝上', () => {
    expect(screen({ ...top, pitch: 0.75 }, [0, 1e11, 0])[1]).toBeLessThan(300);
  });

  it('三个方向互相垂直且长度为 1', () => {
    const { right, up, forward } = cameraAxes({ ...top, yaw: 1.1, pitch: 0.4 });
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const axis of [right, up, forward]) expect(length(axis)).toBeCloseTo(1);
    expect(dot(right, up)).toBeCloseTo(0);
    expect(dot(right, forward)).toBeCloseTo(0);
    expect(dot(up, forward)).toBeCloseTo(0);
  });
});

describe('orbitPath', () => {
  it.each([
    ['一般位置', [3e11, 2e10, -4e11]],
    ['正好在 +X 方向', [5e11, 0, 0]],
    ['正好在 -X 方向', [-5e11, 0, 0]],
  ] as [string, Vec3][])('%s：正圆，穿过天体，首尾相接', (_, body) => {
    const center: Vec3 = [1e10, -2e9, 3e10];
    const at: Vec3 = [center[0] + body[0], center[1] + body[1], center[2] + body[2]];
    const points = orbitPath(center, at);
    const radius = length(body);
    for (const point of points) expect(distance(point, center) / radius).toBeCloseTo(1, 9);
    expect(points[(points.length - 1) / 2]).toEqual(at);
    expect(distance(points[0]!, points[points.length - 1]!) / radius).toBeLessThan(1e-9);
  });

  it('天体和中心重合时没有轨道', () => {
    expect(orbitPath([1, 2, 3], [1, 2, 3])).toEqual([]);
  });
});

describe('裁剪', () => {
  it('clipNear 把相机后面的一端裁到近平面，全在后面时没有线', () => {
    const [front, back]: Vec3[] = [
      [0, 0, 10],
      [10, 0, -10],
    ];
    expect(clipNear(front!, back!, 0)).toEqual([front, [5, 0, 0]]);
    expect(clipNear(back!, front!, 0)).toEqual([[5, 0, 0], front]);
    expect(clipNear(back!, back!, 0)).toBeUndefined();
    expect(clipNear(front!, front!, 0)).toEqual([front, front]);
  });

  it('mayCross 只排除整条都在画面同一侧外面的线段', () => {
    expect(mayCross([-900, 10], [-100, 20], view)).toBe(false);
    expect(mayCross([-900, 10], [900, 20], view)).toBe(true);
    expect(mayCross([10, 700], [20, 900], view)).toBe(false);
  });
});

it('formatDistance：0.1 AU 以上用 AU，近的用公里', () => {
  expect(formatDistance(2.345 * METERS_PER_AU, 'en-US')).toMatch(/^2\.3[45] AU$/);
  expect(formatDistance(0.1 * METERS_PER_AU, 'en-US')).toBe('0.10 AU');
  expect(formatDistance(123_456_000, 'en-US')).toBe('123,456 km');
  expect(formatDistance(2500, 'en-US')).toBe('2.5 km');
});

describe('正交', () => {
  const flat: Camera = { ...top, flat: 1 };
  it('高低不影响画面上的位置，次序照旧分得出', () => {
    const [low, high]: Vec3[] = [
      [2e11, -3e11, 1e11],
      [2e11, 6e11, 1e11],
    ];
    const [a, b] = [screen(flat, low!), screen(flat, high!)];
    expect(a[0]).toBeCloseTo(b[0]);
    expect(a[1]).toBeCloseTo(b[1]);
    expect(screen(top, low!)[0]).not.toBeCloseTo(screen(top, high!)[0], 0);
    const order = depthIn(flat);
    expect(order(high!)).toBeLessThan(order(low!));
  });

  it('变过去的途中，焦点处的比例不变', () => {
    for (const k of [0, 0.3, 0.9, 1]) {
      expect(screen({ ...top, flat: k }, [1e11, 0, 0])[0]).toBeCloseTo(
        screen(top, [1e11, 0, 0])[0],
      );
    }
  });

  it('模型的镜头跟着退远，视角有下限', () => {
    expect(lensOf(top, view)).toBeCloseTo(focalLength(view));
    expect(lensOf({ ...top, flat: 0.5 }, view)).toBeCloseTo(focalLength(view) * 2);
    expect(lensOf(flat, view)).toBeCloseTo(focalLength(view) * 500);
  });
});
