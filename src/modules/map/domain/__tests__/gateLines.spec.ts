import { describe, expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import {
  exitPoint,
  farPoint,
  hopsIn,
  joined,
  lightPath,
  nearestLine,
  type HopKind,
  type RouteLine,
} from '../gateLines';
import { cameraAxes, dot } from '@/shared/orbit/camera';

/** SDE 里的真实坐标（千分之一光年） */
const at = (id: number, position: [number, number, number], flat?: [number, number]) =>
  ({ id, position, flat }) as unknown as MapSystem;
const JITA = at(30000142, [-13642, 6422, 12417], [-4560, 18893]);
const PERIMETER = at(30000144, [-15143, 6862, 11012], [-5212, 18458]);
const MUVOLAILEN = at(30002780, [-13472, 10306, 13435], [-10858, 22584]);

describe('连线指向哪里', () => {
  /** 正上方看，画面上的方向：右为 0°，逆时针 */
  const angle = (there: MapSystem, mode: '2d' | '3d') => {
    const { right, up } = cameraAxes({
      target: [0, 0, 0],
      yaw: 0,
      pitch: Math.PI / 2,
      distance: 1,
    });
    const far = farPoint([0, 0, 0], JITA, there, mode)!;
    return Math.round((Math.atan2(dot(far, up), dot(far, right)) * 180) / Math.PI);
  };
  it('和星图上的方向一样', () => {
    expect(angle(PERIMETER, '2d')).toBe(-146);
    expect(angle(PERIMETER, '3d')).toBe(-137);
    expect(angle(MUVOLAILEN, '2d')).toBe(150);
    expect(angle(MUVOLAILEN, '3d')).toBe(81);
  });
  it('3D 里上下和游戏一样：Y 更大的星系在下面', () => {
    const far = (there: MapSystem) => farPoint([0, 0, 0], JITA, there, '3d')!;
    expect(far(MUVOLAILEN)[1]).toBeLessThan(0);
    expect(far(at(1, [-13642, 0, 12417]))[1]).toBeGreaterThan(0);
  });
  it('二维布局里没有位置的没有连线', () => {
    expect(farPoint([0, 0, 0], JITA, at(1, [0, 0, 0]), '2d')).toBeUndefined();
  });
});

it('exitPoint：走出框的地方；终点在框里时原样返回', () => {
  const box = [16, 64, 984, 612] as const;
  expect(exitPoint([100, 100], [1e9, 1e9], box)).toEqual([612, 612]);
  expect(exitPoint([100, 100], [300, 200], box)).toEqual([300, 200]);
});

describe('nearestLine', () => {
  const flat = { from: [0, 0], end: [100, 0] } as const;
  it('离线 5 像素算指着，7 像素不算，两头以外不算', () => {
    expect(nearestLine([50, 5], [flat])).toBe(0);
    expect(nearestLine([50, 7], [flat])).toBeUndefined();
    expect(nearestLine([110, 0], [flat])).toBeUndefined();
  });
  it('同一点出来的两条取近的；重合的取起点近的', () => {
    const steep = { from: [0, 0], end: [100, 10] } as const;
    expect(nearestLine([90, 1], [steep, flat])).toBe(1);
    expect(nearestLine([90, 8], [flat, steep])).toBe(1);
    expect(nearestLine([70, 0], [flat, { from: [60, 0], end: [100, 0] }])).toBe(1);
  });
});

describe('路线经过这个星系', () => {
  const HERE = 5;
  const route = (nodes: number[], kinds: HopKind[], next?: number): RouteLine => ({
    nodes,
    kinds,
    colors: kinds.map((_, i) => `c${i}`),
    next,
  });
  const only = (line: RouteLine) => {
    const passes = hopsIn(line, HERE);
    expect(passes).toHaveLength(1);
    return passes[0]!;
  };
  const drawn = (line: RouteLine) => {
    const path = lightPath(only(line));
    return (
      path && [
        path.stops.map((stop) => `${stop.line}${stop.edge ? '>' : ''}`),
        path.segments.map((part) => part.along),
      ]
    );
  };

  it('两座不同的门：中间有一条线，亮光 4 个点', () => {
    const line = route([1, HERE, 2], ['gate', 'gate']);
    expect(only(line)).toMatchObject({
      in: { system: 1, color: 'c0' },
      out: { system: 2, color: 'c1' },
    });
    expect(joined(only(line))).toBe(true);
    expect(drawn(line)).toEqual([
      ['gate:1>', 'gate:1', 'gate:2', 'gate:2>'],
      ['line', 'join', 'line'],
    ]);
  });
  it('从同一座门进出：门只写一次', () => {
    const line = route([1, HERE, 1], ['gate', 'gate']);
    expect(joined(only(line))).toBe(false);
    expect(drawn(line)).toEqual([
      ['gate:1>', 'gate:1', 'gate:1>'],
      ['line', 'line'],
    ]);
  });
  it('起点、终点各 2 个点', () => {
    expect(drawn(route([HERE, 2], ['gate']))![0]).toEqual(['gate:2', 'gate:2>']);
    expect(drawn(route([1, HERE], ['gate']))![0]).toEqual(['gate:1>', 'gate:1']);
  });
  it('跳跃接过门：恒星到星门那一段不画', () => {
    const line = route([1, HERE, 2], ['jump', 'gate']);
    expect(joined(only(line))).toBe(false);
    expect(drawn(line)).toEqual([
      ['jump:1>', 'jump:1', 'gate:2', 'gate:2>'],
      ['line', 'hidden', 'line'],
    ]);
    // 跳进来再走跳桥：都从恒星算
    expect(drawn(route([1, HERE, 2], ['jump', 'bridge']))![1]).toEqual(['line', 'line']);
  });
  it('导航时只有现在的和下一个星系有亮光', () => {
    const gates: HopKind[] = ['gate', 'gate'];
    expect(drawn(route([1, HERE, 2], gates, 1))![0]).toEqual(['gate:1', 'gate:2', 'gate:2>']);
    expect(drawn(route([1, HERE, 2], gates, 0))![0]).toEqual(['gate:1>', 'gate:1']);
    expect(drawn(route([1, HERE, 2, 3, 4], [...gates, 'gate', 'gate'], 3))).toBeUndefined();
  });
  it('经过两次都算；不经过的没有', () => {
    const line = route([1, HERE, 2, HERE, 3], ['gate', 'gate', 'gate', 'gate']);
    expect(hopsIn(line, HERE).map((pass) => [pass.in?.system, pass.out?.system])).toEqual([
      [1, 2],
      [2, 3],
    ]);
    expect(hopsIn(line, 9)).toEqual([]);
  });
});
