/**
 * 空间站和星门拉近后的简化外形，只区分种族，不是游戏里的模型。
 * 坐标以自身半径为 1，Y 向上。
 */
import type { Vec3 } from './orbit';
import { add, dot, length, scale, subtract } from './orbit';

export interface Face {
  points: Vec3[];
  /** 朝外的方向，单位长度 */
  normal: Vec3;
  center: Vec3;
  /** 用第几个颜色 */
  paint: number;
}
export interface Shape {
  faces: Face[];
  /** 主色、辅色、灯光；灯光不受明暗影响 */
  colors: readonly [string, string, string];
}
const LAMP = 2;

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** `inside`：这一面背后、物体内部的一点，用来认出哪边朝外 */
const faceOf = (points: Vec3[], inside: Vec3, paint: number): Face => {
  const center = scale(points.reduce(add), 1 / points.length);
  const turned = cross(subtract(points[1]!, points[0]!), subtract(points[2]!, points[0]!));
  const unit = scale(turned, 1 / (length(turned) || 1));
  const normal = dot(unit, subtract(center, inside)) < 0 ? scale(unit, -1) : unit;
  return { points, normal, center, paint };
};

const box = (center: Vec3, half: Vec3, paint = 0): Face[] =>
  [0, 1, 2].flatMap((axis) =>
    [-1, 1].map((side) => {
      const corner = (a: number, b: number): Vec3 => {
        const offset: [number, number, number] = [0, 0, 0];
        offset[axis] = half[axis]! * side;
        offset[(axis + 1) % 3] = half[(axis + 1) % 3]! * a;
        offset[(axis + 2) % 3] = half[(axis + 2) % 3]! * b;
        return add(center, offset);
      };
      return faceOf([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], center, paint);
    }),
  );

/** 绕 Y 轴的回转体；`profile` 是从下到上的半径和高度 */
const lathe = (
  profile: readonly (readonly [number, number])[],
  sides: number,
  paint = 0,
  center: Vec3 = [0, 0, 0],
): Face[] => {
  const at = (r: number, y: number, i: number): Vec3 => {
    const angle = (i / sides) * Math.PI * 2;
    return add(center, [r * Math.cos(angle), y, r * Math.sin(angle)]);
  };
  const faces: Face[] = [];
  for (let k = 1; k < profile.length; k++) {
    const [r0, y0] = profile[k - 1]!;
    const [r1, y1] = profile[k]!;
    const inside = add(center, [0, (y0 + y1) / 2, 0]);
    for (let i = 0; i < sides; i++) {
      const points = [
        ...(r0 ? [at(r0, y0, i), at(r0, y0, i + 1)] : [at(0, y0, 0)]),
        ...(r1 ? [at(r1, y1, i + 1), at(r1, y1, i)] : [at(0, y1, 0)]),
      ];
      if (points.length > 2) faces.push(faceOf(points, inside, paint));
    }
  }
  return faces;
};

interface Ring {
  radius: number;
  /** 截面的半宽（径向）和半高（沿轴） */
  half: readonly [number, number];
  sides: number;
  paint?: number;
  /** 只画一段，单位是整圈 */
  from?: number;
  to?: number;
  /** 立起来：轴沿 Z；否则沿 Y */
  upright?: boolean;
  center?: Vec3;
}
const ring = ({
  radius,
  half: [wide, high],
  sides,
  paint = 0,
  from = 0,
  to = 1,
  upright = false,
  center = [0, 0, 0],
}: Ring): Face[] => {
  const at = (r: number, h: number, i: number): Vec3 => {
    const angle = (from + ((to - from) * i) / sides) * Math.PI * 2;
    const [a, b] = [r * Math.cos(angle), r * Math.sin(angle)];
    return add(center, upright ? [a, b, h] : [a, h, b]);
  };
  const corners = [
    [radius - wide, -high],
    [radius + wide, -high],
    [radius + wide, high],
    [radius - wide, high],
  ] as const;
  const faces: Face[] = [];
  for (let i = 0; i < sides; i++) {
    const inside = at(radius, 0, i + 0.5);
    corners.forEach(([r0, h0], k) => {
      const [r1, h1] = corners[(k + 1) % 4]!;
      faces.push(
        faceOf([at(r0, h0, i), at(r1, h1, i), at(r1, h1, i + 1), at(r0, h0, i + 1)], inside, paint),
      );
    });
    if (to - from < 1 && (i === 0 || i === sides - 1)) {
      const end = i ? sides : 0;
      faces.push(
        faceOf(
          corners.map(([r, h]) => at(r, h, end)),
          inside,
          paint,
        ),
      );
    }
  }
  return faces;
};

/** SDE 的 raceID */
const CALDARI = 1;
const MINMATAR = 2;
const AMARR = 4;
const GALLENTE = 8;
const JOVE = 16;
const TRIGLAVIAN = 135;

const COLORS: Record<number, Shape['colors']> = {
  [CALDARI]: ['#7d8c9c', '#4c5a69', '#9fd4ff'],
  [MINMATAR]: ['#94674b', '#5e5049', '#ffb27a'],
  [AMARR]: ['#c29a55', '#80602f', '#ffe9a8'],
  [GALLENTE]: ['#7f9c92', '#4d655f', '#a8ffd9'],
  [JOVE]: ['#7c938c', '#44544f', '#b8ffe4'],
  [TRIGLAVIAN]: ['#5c5552', '#332e2d', '#ff5a48'],
};
const PLAIN: Shape['colors'] = ['#8f969f', '#5a616a', '#cfe6ff'];

const STATIONS: Record<number, () => Face[]> = {
  [CALDARI]: () => [
    ...box([0, 0, 0], [0.2, 0.72, 0.26]),
    ...box([0.36, 0.12, 0], [0.13, 0.46, 0.36], 1),
    ...box([-0.34, -0.14, 0.04], [0.12, 0.36, 0.3], 1),
    ...box([0, -0.3, 0], [0.62, 0.07, 0.42]),
    ...box([0.05, 0.86, 0], [0.04, 0.14, 0.04], 1),
    ...box([0, 0.3, 0.27], [0.14, 0.03, 0.015], LAMP),
    ...box([0, 0.12, 0.27], [0.14, 0.03, 0.015], LAMP),
    ...box([0, 0.3, -0.27], [0.14, 0.03, 0.015], LAMP),
  ],
  [MINMATAR]: () => [
    ...box([0, 0, 0], [0.08, 0.95, 0.08], 1),
    ...box([0.24, 0.42, 0.04], [0.22, 0.16, 0.2]),
    ...box([-0.26, 0.05, -0.05], [0.24, 0.13, 0.24]),
    ...box([0.18, -0.36, 0.1], [0.18, 0.2, 0.16]),
    ...box([0, 0.18, 0], [0.78, 0.025, 0.025], 1),
    ...box([0, -0.12, 0], [0.025, 0.025, 0.78], 1),
    ...box([0.72, 0.18, 0], [0.07, 0.24, 0.07]),
    ...box([0, -0.12, 0.72], [0.07, 0.2, 0.07]),
    ...box([-0.26, 0.05, 0.2], [0.14, 0.025, 0.015], LAMP),
  ],
  [AMARR]: () => [
    ...lathe(
      [
        [0, -0.95],
        [0.14, -0.4],
        [0.26, 0],
        [0.13, 0.5],
        [0, 1],
      ],
      8,
    ),
    ...ring({ radius: 0.56, half: [0.09, 0.05], sides: 20, paint: 0 }),
    ...box([0, 0, 0], [0.5, 0.035, 0.06], 1),
    ...box([0, 0, 0], [0.06, 0.035, 0.5], 1),
    ...ring({ radius: 0.24, half: [0.04, 0.02], sides: 12, paint: LAMP, center: [0, 0.2, 0] }),
  ],
  [GALLENTE]: () => [
    ...lathe(
      [
        [0, -0.85],
        [0.1, -0.5],
        [0.34, -0.22],
        [0.44, 0.02],
        [0.36, 0.26],
        [0.16, 0.42],
        [0, 0.46],
      ],
      12,
    ),
    ...ring({ radius: 0.78, half: [0.1, 0.06], sides: 24, paint: 1 }),
    ...box([0.55, 0, 0], [0.2, 0.03, 0.05], 1),
    ...box([-0.55, 0, 0], [0.2, 0.03, 0.05], 1),
    ...ring({ radius: 0.45, half: [0.015, 0.02], sides: 16, paint: LAMP }),
  ],
  [TRIGLAVIAN]: () => [
    ...ring({ radius: 0.75, half: [0.1, 0.1], sides: 3, upright: true }),
    ...lathe(
      [
        [0, -0.3],
        [0.24, 0],
        [0, 0.3],
      ],
      3,
      LAMP,
    ),
  ],
};
const plainStation = () => [
  ...lathe(
    [
      [0, -0.8],
      [0.26, -0.5],
      [0.26, 0.5],
      [0, 0.8],
    ],
    8,
  ),
  ...ring({ radius: 0.68, half: [0.08, 0.07], sides: 16, paint: 1 }),
  ...box([0, 0, 0], [0.62, 0.03, 0.04], 1),
  ...ring({ radius: 0.27, half: [0.015, 0.03], sides: 8, paint: LAMP }),
];

/** 星门：中间留空，跃迁口朝 Z */
const core = () =>
  ring({ radius: 0.2, half: [0.025, 0.025], sides: 16, paint: LAMP, upright: true });
const GATES: Record<number, () => Face[]> = {
  [CALDARI]: () => [
    ...box([0.42, 0, 0], [0.12, 0.82, 0.14]),
    ...box([-0.42, 0, 0], [0.12, 0.7, 0.14]),
    ...box([0, 0.42, 0], [0.34, 0.06, 0.09], 1),
    ...box([0, -0.42, 0], [0.34, 0.06, 0.09], 1),
    ...core(),
  ],
  [MINMATAR]: () => [
    ...box([0.3, 0, 0], [0.05, 0.95, 0.05]),
    ...box([-0.3, 0.05, 0.06], [0.05, 0.8, 0.05]),
    ...box([0, 0.5, 0], [0.4, 0.04, 0.04], 1),
    ...box([0, -0.5, 0], [0.4, 0.04, 0.04], 1),
    ...ring({ radius: 0.36, half: [0.05, 0.07], sides: 6, upright: true, paint: 1 }),
    ...core(),
  ],
  [AMARR]: () => [
    ...ring({ radius: 0.62, half: [0.07, 0.09], sides: 14, from: 0.06, to: 0.44, upright: true }),
    ...ring({ radius: 0.62, half: [0.07, 0.09], sides: 14, from: 0.56, to: 0.94, upright: true }),
    ...box([0, 0.84, 0], [0.04, 0.15, 0.04], 1),
    ...box([0, -0.84, 0], [0.04, 0.15, 0.04], 1),
    ...core(),
  ],
  [GALLENTE]: () => [
    ...ring({ radius: 0.56, half: [0.09, 0.08], sides: 22, upright: true }),
    ...lathe(
      [
        [0, -0.2],
        [0.12, 0],
        [0, 0.2],
      ],
      8,
      1,
      [0.8, 0, 0],
    ),
    ...lathe(
      [
        [0, -0.2],
        [0.12, 0],
        [0, 0.2],
      ],
      8,
      1,
      [-0.8, 0, 0],
    ),
    ...core(),
  ],
  [TRIGLAVIAN]: () => [
    ...ring({ radius: 0.8, half: [0.08, 0.08], sides: 3, upright: true }),
    ...ring({ radius: 0.45, half: [0.04, 0.05], sides: 3, upright: true, paint: 1 }),
    ...core(),
  ],
};
const plainGate = () => [
  ...ring({ radius: 0.66, half: [0.07, 0.07], sides: 8, upright: true }),
  ...ring({ radius: 0.42, half: [0.03, 0.05], sides: 8, upright: true, paint: 1 }),
  ...core(),
];

const made = new Map<string, Shape>();

/** 种族不认识的用通用外形 */
export function shapeOf(kind: 'station' | 'gate', raceID = 0): Shape {
  const key = `${kind}:${raceID}`;
  let shape = made.get(key);
  if (!shape) {
    const build =
      kind === 'gate' ? (GATES[raceID] ?? plainGate) : (STATIONS[raceID] ?? plainStation);
    shape = { faces: build(), colors: COLORS[raceID] ?? PLAIN };
    made.set(key, shape);
  }
  return shape;
}
