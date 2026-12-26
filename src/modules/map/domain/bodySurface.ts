/**
 * 天体表面的花纹：按类型用噪声算出来，不用 CCP 的贴图，和游戏里同一颗的地形不一样。
 * 用天体 ID 做随机数，同一颗每次都相同。算一张大的要几十毫秒，所以可以分几次算完。
 */
import { planetKeyOfTypeID, type PlanetKey } from '@/modules/pi';
import type { SystemBody } from './systemBodies';

export type SurfaceKey = PlanetKey | 'moon' | 'shattered' | 'scorched' | 'star';
type Rgb = readonly [number, number, number];

const SHATTERED = 30889;
const SCORCHED = 73911;

/** 用哪种花纹；画不成球的返回 undefined */
export const surfaceOf = (body: Pick<SystemBody, 'kind' | 'typeID'>): SurfaceKey | undefined => {
  if (body.kind === 'moon' || body.kind === 'star') return body.kind;
  if (body.kind !== 'planet') return undefined;
  if (body.typeID === SHATTERED) return 'shattered';
  if (body.typeID === SCORCHED) return 'scorched';
  return planetKeyOfTypeID(body.typeID) ?? 'barren';
};

/** 有大气的，边缘有一圈光 */
export const ATMOSPHERES: Partial<Record<SurfaceKey, string>> = {
  temperate: '#8fc4ff',
  oceanic: '#7fbcff',
  gas: '#e8cfa8',
  storm: '#a9b4ff',
  ice: '#d5efff',
  plasma: '#d79bff',
};

/** mulberry32：给一个整数，得到一串固定的随机数 */
export function randomOf(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Noise = (x: number, y: number, z: number) => number;

/** 三维值噪声，0 到 1。在球面上取值，所以接缝和两极都连续 */
function noiseOf(random: () => number): Noise {
  const order = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const values = Float32Array.from({ length: 256 }, random);
  const at = (x: number, y: number, z: number) =>
    values[order[(order[(order[x & 255]! + y) & 255]! + z) & 255]!]!;
  return (x, y, z) => {
    const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    let [fx, fy, fz] = [x - ix, y - iy, z - iz];
    fx *= fx * (3 - 2 * fx);
    fy *= fy * (3 - 2 * fy);
    fz *= fz * (3 - 2 * fz);
    const edge = (dy: number, dz: number) => {
      const a = at(ix, iy + dy, iz + dz);
      return a + (at(ix + 1, iy + dy, iz + dz) - a) * fx;
    };
    const near = edge(0, 0) + (edge(1, 0) - edge(0, 0)) * fy;
    const far = edge(0, 1) + (edge(1, 1) - edge(0, 1)) * fy;
    return near + (far - near) * fz;
  };
}

/** 几层噪声叠起来，越来越细 */
const layered =
  (noise: Noise, octaves: number): Noise =>
  (x, y, z) => {
    let [sum, weight, total] = [0, 1, 0];
    for (let i = 0; i < octaves; i++) {
      sum += noise(x, y, z) * weight;
      total += weight;
      weight *= 0.52;
      x = x * 2.03 + 17.1;
      y = y * 2.03 + 5.3;
      z = z * 2.03 + 9.7;
    }
    return sum / total;
  };

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const step = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
/** 颜色条：位置从小到大 */
const ramp = (stops: readonly (readonly [number, Rgb])[], v: number): Rgb => {
  for (let i = 1; i < stops.length; i++) {
    const [to, color] = stops[i]!;
    const [from, before] = stops[i - 1]!;
    if (v < to) return mix(before, color, clamp((v - from) / (to - from)));
  }
  return stops[stops.length - 1]![1];
};

/** 球面上一点的颜色，和自己发光的程度（0 到 1，背着恒星的一面也看得见） */
type Shade = (x: number, y: number, z: number) => readonly [Rgb, number];

const GAS: readonly (readonly [Rgb, Rgb, Rgb])[] = [
  [
    [222, 196, 156],
    [166, 118, 80],
    [240, 226, 200],
  ],
  [
    [196, 176, 150],
    [122, 100, 88],
    [228, 214, 196],
  ],
  [
    [214, 168, 118],
    [148, 84, 58],
    [244, 216, 170],
  ],
  [
    [156, 178, 196],
    [92, 112, 140],
    [214, 224, 230],
  ],
];

/** 裂纹：噪声穿过中间值的地方，1 是正中 */
const crack = (v: number, width: number) => 1 - clamp(Math.abs(v - 0.5) / width);

function shadeOf(key: SurfaceKey, random: () => number): Shade {
  const noise = noiseOf(random);
  const coarse = layered(noise, 5);
  const fine = layered(noise, 3);
  const shift = random() * 0.08 - 0.04;
  const clouds = (x: number, y: number, z: number, cover: number) =>
    step(cover, cover + 0.2, coarse(x * 2.4 + 40 + fine(x * 2, y * 2, z * 2), y * 4.2, z * 2.4));
  const CLOUD: Rgb = [238, 242, 246];

  switch (key) {
    case 'temperate':
    case 'oceanic': {
      const sea = key === 'temperate' ? 0.49 + shift : 0.64 + shift * 0.5;
      return (x, y, z) => {
        const h = coarse(x * 1.9, y * 1.9, z * 1.9);
        const cold = step(0.8, 0.93, Math.abs(y) + (h - 0.5) * 0.35);
        const dry = step(0.42, 0.62, fine(x * 2.6 + 30, y * 3.4, z * 2.6) - Math.abs(y) * 0.25);
        const ground = ramp(
          [
            [0, mix([74, 104, 58], [158, 136, 88], dry)],
            [0.12, mix([58, 88, 50], [140, 114, 74], dry)],
            [0.24, [122, 108, 88]],
          ],
          h - sea,
        );
        const water = ramp(
          [
            [0, [14, 34, 74]],
            [0.7, [20, 58, 108]],
            [1, [46, 112, 142]],
          ],
          h / sea,
        );
        const base = mix(h > sea ? ground : water, [226, 234, 240], cold);
        return [mix(base, CLOUD, clouds(x, y, z, 0.53) * 0.85), 0];
      };
    }
    case 'ice':
      return (x, y, z) => {
        const h = coarse(x * 2.2, y * 2.2, z * 2.2);
        const base = ramp(
          [
            [0.3, [126, 164, 190]],
            [0.5, [188, 214, 228]],
            [0.7, [236, 244, 248]],
          ],
          h,
        );
        const line = crack(coarse(x * 3 + 20, y * 3, z * 3), 0.022);
        return [mix(base, [84, 122, 156], line * 0.7), 0];
      };
    case 'gas':
    case 'storm': {
      const [light, dark, pale]: readonly [Rgb, Rgb, Rgb] =
        key === 'storm'
          ? [
              [128, 146, 206],
              [62, 70, 128],
              [214, 222, 246],
            ]
          : GAS[Math.floor(random() * GAS.length)]!;
      const count = key === 'storm' ? 3 : 5 + random() * 4;
      const swirl = key === 'storm' ? 0.95 : 0.22;
      return (x, y, z) => {
        const bend = (coarse(x * 2, y * 3.5, z * 2) - 0.5) * swirl;
        const band = noise(7.3, (y + bend) * count + 60, 3.1);
        const streak = fine(x * 2.5, (y + bend * 0.6) * 22, z * 2.5);
        const base = mix(dark, light, step(0.2, 0.8, band * 0.8 + streak * 0.25));
        const top = step(0.55, 0.85, fine(x * 3 + 11, (y + bend) * 9, z * 3));
        return [mix(base, pale, top * 0.55), 0];
      };
    }
    case 'lava':
    case 'shattered':
      return (x, y, z) => {
        const h = coarse(x * 2.4, y * 2.4, z * 2.4);
        const base = ramp(
          [
            [0.3, [36, 28, 27]],
            [0.55, [74, 56, 50]],
            [0.75, [112, 90, 80]],
          ],
          h,
        );
        const wide = key === 'lava' ? 0.045 : 0.03;
        const line = crack(coarse(x * 2.1 + 20, y * 2.1, z * 2.1), wide);
        const pool = key === 'lava' ? step(0.4, 0.3, h) : 0;
        const heat = Math.max(line * line, pool);
        return [
          mix(base, mix([196, 52, 16], [255, 190, 90], heat * heat), clamp(heat * 1.4)),
          heat,
        ];
      };
    case 'plasma':
      return (x, y, z) => {
        const h = coarse(x * 2, y * 2, z * 2);
        const line = crack(coarse(x * 2.6 + 20 + h, y * 2.6, z * 2.6), 0.06);
        const base = ramp(
          [
            [0.3, [40, 22, 62]],
            [0.55, [98, 52, 128]],
            [0.75, [156, 100, 178]],
          ],
          h,
        );
        return [mix(base, [240, 190, 255], line * line * 0.9), line * line * 0.8];
      };
    case 'star':
      return (x, y, z) => {
        const cell = fine(x * 9, y * 9, z * 9);
        const wave = coarse(x * 2.5 + 9, y * 2.5, z * 2.5);
        const v = 255 * clamp(0.68 + (cell - 0.5) * 0.4 + (wave - 0.5) * 0.45);
        return [[v, v, v], 1];
      };
    case 'moon': {
      const warm = random() * 0.12 - 0.04;
      return (x, y, z) => {
        const h = coarse(x * 1.8, y * 1.8, z * 1.8);
        const v = 78 + 96 * step(0.34, 0.62, h) + 60 * (fine(x * 9, y * 9, z * 9) - 0.5);
        return [[v * (1 + warm), v, v * (1 - warm)], 0];
      };
    }
    default: {
      const [low, middle, high]: readonly [Rgb, Rgb, Rgb] =
        key === 'scorched'
          ? [
              [34, 30, 28],
              [64, 52, 44],
              [104, 84, 68],
            ]
          : [
              [98, 74, 56],
              [160, 128, 96],
              [204, 178, 142],
            ];
      return (x, y, z) => {
        const h = coarse(x * 2.2, y * 2.6, z * 2.2) + shift;
        const dune = fine(x * 5, y * 11, z * 5);
        return [
          ramp(
            [
              [0.32, low],
              [0.5, middle],
              [0.68, high],
            ],
            h + (dune - 0.5) * 0.18,
          ),
          0,
        ];
      };
    }
  }
}

const CRATERED: ReadonlySet<SurfaceKey> = new Set(['moon', 'barren', 'scorched']);

/** 一张花纹：经纬展开，四个字节是红、绿、蓝和发光程度 */
export class Surface {
  readonly data: Uint8Array;
  readonly height: number;
  private row = 0;
  private shade: Shade;
  private random: () => number;

  constructor(
    readonly key: SurfaceKey,
    seed: number,
    /** 必须是 2 的幂 */
    readonly width: number,
  ) {
    this.height = width / 2;
    this.data = new Uint8Array(width * this.height * 4);
    this.random = randomOf(seed);
    this.shade = shadeOf(key, this.random);
  }

  get ready(): boolean {
    return this.row >= this.height;
  }

  /** 接着算，到 `overtime` 返回真为止；至少算一行 */
  work(overtime: () => boolean = () => false): void {
    const { width, height, data } = this;
    while (this.row < height) {
      const latitude = Math.PI * (0.5 - (this.row + 0.5) / height);
      const [y, flat] = [Math.sin(latitude), Math.cos(latitude)];
      for (let i = 0; i < width; i++) {
        const longitude = ((i + 0.5) / width - 0.5) * Math.PI * 2;
        const [color, glow] = this.shade(Math.sin(longitude) * flat, y, Math.cos(longitude) * flat);
        const at = (this.row * width + i) * 4;
        for (let k = 0; k < 3; k++) data[at + k] = Math.max(0, Math.min(255, color[k]!));
        data[at + 3] = glow * 255;
      }
      this.row++;
      if (this.row === height && CRATERED.has(this.key)) this.crater();
      if (overtime()) return;
    }
  }

  /** 环形山：坑底暗，坑沿亮 */
  private crater() {
    const { width, height, data, random } = this;
    const count = this.key === 'moon' ? 130 : 24;
    for (let n = 0; n < count; n++) {
      const [y0, longitude0] = [random() * 1.9 - 0.95, (random() - 0.5) * Math.PI * 2];
      const size = 0.018 + 0.13 * random() ** 5;
      const latitude0 = Math.asin(y0);
      const reach = size * 1.3;
      const [top, bottom] = [latitude0 + reach, latitude0 - reach].map((v) =>
        Math.floor((0.5 - v / Math.PI) * height),
      ) as [number, number];
      for (let row = Math.max(0, top); row <= Math.min(height - 1, bottom); row++) {
        const latitude = Math.PI * (0.5 - (row + 0.5) / height);
        const flat = Math.cos(latitude);
        const across = Math.min(
          width / 2,
          Math.ceil((reach / Math.max(flat, 0.02) / Math.PI / 2) * width),
        );
        const middle = Math.floor((longitude0 / Math.PI / 2 + 0.5) * width);
        for (let i = middle - across; i < middle + across; i++) {
          const longitude = ((i + 0.5) / width - 0.5) * Math.PI * 2;
          const cosine =
            Math.sin(latitude) * y0 + flat * Math.cos(latitude0) * Math.cos(longitude - longitude0);
          const gap = Math.acos(Math.min(1, cosine)) / size;
          if (gap > 1.3) continue;
          const light = gap < 0.85 ? 0.8 : 1 + 0.22 * (1 - Math.min(1, Math.abs(gap - 1) / 0.3));
          const at = (row * width + (i & (width - 1))) * 4;
          for (let k = 0; k < 3; k++) data[at + k] = Math.min(255, data[at + k]! * light);
        }
      }
    }
  }
}
