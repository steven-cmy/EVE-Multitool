import { expect, it } from 'vitest';
import { distance, toCamera, toScreen, type Vec3 } from '@/shared/orbit/camera';
import { buildRooms } from '../data';
import {
  CELL,
  clearYaw,
  fitCamera,
  framed,
  intoRing,
  LEAST,
  rangeRings,
  RING,
  roomFrame,
  roomPlaces,
} from '../layout';
import { roomsFile } from './fixture';

const rooms = buildRooms(roomsFile(), 101)!;
const view = { width: 900, height: 600 };

it('打开一间时看落点和要紧的东西，普通建筑不算；什么都没有时有最小范围', () => {
  // 落点、门、两处刷新区、炮台，没有石头
  expect(framed(rooms[1]!)).toHaveLength(5);
  expect(roomFrame(rooms[2]!).radius).toBe(LEAST);
  expect(roomFrame({ ...rooms[2]!, items: [] })).toEqual({ center: [0, 0, 0], radius: LEAST });
});

it('镜头正好放下所有的点，不留多余的空', () => {
  const points: Vec3[] = [
    [0, 0, 0],
    [90000, 0, 20000],
    [-30000, 40000, -70000],
  ];
  for (const angle of [
    { yaw: 0.5, pitch: 0.62, flat: 0 },
    { yaw: 0, pitch: Math.PI / 2, flat: 1 },
  ]) {
    const camera = fitCamera(points, angle, view, { margin: 2500, least: LEAST });
    const spots = points.map((point) => toScreen(toCamera(camera)(point), view));
    const reach = spots.map(([x, y]) => [Math.abs(x - 450) / 410, Math.abs(y - 300) / 244]).flat();
    expect(Math.max(...reach)).toBeLessThanOrEqual(1);
    expect(Math.max(...reach)).toBeGreaterThan(0.8);
  }
});

it('总览换个方向看，圈就不挡在一起；俯视时上下两层也错开', () => {
  const at = (...spots: Vec3[]) => roomPlaces(spots.map((spot) => ({ ...rooms[0]!, spot })));
  const open = { yaw: 0.5, pitch: 0.62 };
  const single = at([0, 0, 0]);
  expect(clearYaw(single, open)).toBe(0.5);
  const gap = (places: Vec3[], yaw: number) => {
    const project = toCamera({ target: [0, 0, 0], ...open, yaw, distance: 1, flat: 1 });
    const [a, b] = places.map(project) as [Vec3, Vec3];
    return Math.hypot(a[0] - b[0], (a[1] - b[1]) / Math.sin(open.pitch)) / (2 * RING);
  };
  // 高一层又近一格，默认的方向正好挡住
  const pair = at([0, 0, 0], [0, 1, -1]);
  expect(gap(pair, clearYaw(pair, open))).toBeGreaterThan(1);
  const [low, high] = at([0, 0, 0], [0, 1, 0]) as [Vec3, Vec3];
  expect(Math.hypot(high[0] - low[0], high[2] - low[2])).toBeGreaterThan(CELL * 0.4);
});

it('单间里的东西缩小后还在圈里', () => {
  const frame = roomFrame(rooms[1]!);
  const place: Vec3 = [CELL, 0, 0];
  for (const point of framed(rooms[1]!)) {
    expect(distance(intoRing(place, frame, point), place)).toBeLessThanOrEqual(RING);
  }
});

it('距离圈取整，最多五圈', () => {
  expect(rangeRings({ center: [0, 0, 0], radius: 47000 }, [0, 0, 0])).toEqual(
    [10, 20, 30, 40].map((km) => km * 1000),
  );
  expect(rangeRings({ center: [0, 0, 0], radius: 100000 }, [0, 0, 0])).toHaveLength(5);
  expect(rangeRings({ center: [0, 0, 0], radius: 5000 }, [0, 0, 0])).toEqual([5000]);
});
