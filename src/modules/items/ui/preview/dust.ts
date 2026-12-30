/**
 * 老式粒子：飘雪、黑烟、烟花、残骸的火。在各自节点的坐标里算运动，画成对着镜头的片。
 * 发射和受力照 CCP 公开的 carbonengine/trinity（MIT）的 Tr2DynamicEmitter、Tr2ParticleSystem 和各种力；
 * 着色器没有公开，画法是按配方的参数和贴图推的。
 */
import {
  BufferAttribute,
  type BufferGeometry,
  type Camera,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { ADD, carried, type Follow, OUTPUT, OVER, white } from './effects';
import type { TextureLookup } from './materials';
import type {
  DustForce,
  DustLook,
  DustSource,
  DustSpray,
  EffectDust,
  StillGrain,
  Vec3,
  Vec4,
} from './modelApi';
import type { ParticleField } from './particles';

/** 一步最多推多久，和引擎一样 */
const LONGEST_STEP = 1 / 3;
/** 悄悄走到稳定的样子时一步多长，最多走多久 */
const WARM_STEP = 0.1;
const WARM_LONGEST = 40;
/** 一组最多画几颗 */
const MOST = 2000;

export interface Grain {
  at: Vec3;
  velocity: Vec3;
  /** 活过的比例，活几秒 */
  age: number;
  life: number;
  mass: number;
  /** 从 x 变到 y */
  size: [number, number];
  /** 转角和每秒转多少，弧度 */
  spin: number;
  turn: number;
  tile: number;
  shift: Vec4;
  seed: number;
  /** 身上冒出来的攒着的不足一颗的部分 */
  owed: number;
  depth: number;
  /** 自己的颜色 */
  color?: Vec4;
}

// ---- 受力 ----

const CELLS = 256;
/** 湍流的随机表：每格四个 -0.5 到 0.5 的数，用固定的数列，每次都一样 */
const { table, order } = (() => {
  let state = 1;
  const next = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
  const table = Float32Array.from({ length: CELLS * 4 }, () => next() - 0.5);
  const order = Uint8Array.from({ length: CELLS }, (_, i) => i);
  for (let i = CELLS - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return { table, order };
})();

/** 四维的格点噪声，格子之间直线过渡；加到 `out` 上 */
function addNoise(at: Vec4, power: number, out: Vec3): void {
  const cell = at.map(Math.floor) as Vec4;
  const into = at.map((v, i) => v - cell[i]!) as Vec4;
  for (let corner = 0; corner < 16; corner++) {
    let weight = power;
    let hash = 0;
    for (let axis = 0; axis < 4; axis++) {
      const far = (corner >> axis) & 1;
      weight *= far ? into[axis]! : 1 - into[axis]!;
      hash = order[(hash + cell[axis]! + far) & (CELLS - 1)]!;
    }
    if (weight === 0) continue;
    for (let i = 0; i < 3; i++) out[i]! += weight * table[hash * 4 + i]!;
  }
}

const length = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const along = (v: Vec3, size: number): Vec3 => {
  const long = length(v);
  return long > 1e-9
    ? [(v[0] * size) / long, (v[1] * size) / long, (v[2] * size) / long]
    : [0, 0, 0];
};

/** 一颗受到的一种力 */
export function forceOn(
  force: DustForce,
  { at, velocity, mass }: Pick<Grain, 'at' | 'velocity' | 'mass'>,
  time: number,
  dt: number,
): Vec3 {
  switch (force.kind) {
    case 'drag':
      return velocity.map((v) => -force.by * v) as Vec3;
    case 'fluid': {
      // 最多正好停下来，不会倒着走
      const speed = length(velocity);
      const most = dt > 0 ? mass / dt : 0;
      return velocity.map((v) => -Math.min(force.by * speed, most) * v) as Vec3;
    }
    case 'direct':
      return force.by;
    case 'attractor':
      return along(minus(at, force.at), force.by);
    case 'spring':
      return minus(at, force.at).map((v) => -force.by * v) as Vec3;
    case 'vortex':
      return along(cross(minus(at, force.at), force.axis), force.by);
    case 'turbulence': {
      const out: Vec3 = [0, 0, 0];
      let where = [...at, time].map((v, i) => v * force.often[i]!) as Vec4;
      let [power, sum] = [0.5, 0];
      for (let i = 0; i < force.layers; i++) {
        addNoise(where, power, out);
        sum += power;
        where = where.map((v) => v / force.ratio) as Vec4;
        power *= force.ratio;
      }
      return out.map((v, i) => v * force.by[i]! * sum) as Vec3;
    }
  }
}

// ---- 发射 ----

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const RADIANS = Math.PI / 180;

/** 发射一颗；`from` 是带出它的那一颗 */
export function grainFrom(
  { ranges, shape }: DustSource,
  random: () => number,
  from?: Pick<Grain, 'at' | 'velocity'>,
): Grain {
  const pick = (name: keyof typeof ranges, fallback = 0): Vec4 => {
    const range = ranges[name];
    if (!range) return [fallback, fallback, fallback, fallback];
    const [low, high, whole] = range;
    return low!.map((v, i) => {
      const value = mix(v, high![i]!, random());
      return whole ? Math.floor(value + 0.5) : value;
    }) as Vec4;
  };
  const phi = mix(...shape.phi, random()) * RADIANS;
  const theta = mix(...shape.theta, random()) * RADIANS;
  const share = shape.at.length > 1 ? random() : 0;
  const between = <T extends number[]>(list: T[]) =>
    list[0]!.map((v, i) => mix(v, (list[1] ?? list[0]!)[i]!, share)) as T;
  const [x, y, z, w] = between(shape.turned);
  const way = new Vector3(
    Math.sin(phi) * Math.cos(theta),
    -Math.cos(phi),
    Math.sin(phi) * Math.sin(theta),
  )
    .applyQuaternion({ x, y, z, w } as never)
    .toArray();
  const radius = mix(...shape.radius, random() ** shape.exponent);
  const speed = mix(...shape.speed, random());
  const center = between(shape.at);
  const life = pick('life');
  const size = pick('size', 1);
  return {
    at: way.map((v, i) => v * radius + center[i]! + (from?.at[i] ?? 0)) as Vec3,
    velocity: way.map((v, i) => v * speed + (from?.velocity[i] ?? 0) * shape.carry) as Vec3,
    age: life[0],
    life: life[1],
    mass: pick('mass', 1)[0] || 1,
    size: [size[0], size[1]],
    spin: pick('spin')[0] * RADIANS,
    turn: pick('turn')[0],
    tile: pick('tile')[0],
    shift: pick('shift'),
    seed: random(),
    owed: 0,
    depth: 0,
  };
}

/** 摆好了不动的一颗 */
const stillGrain = ({ at, size, spin, color }: StillGrain): Grain => ({
  at: [...at],
  velocity: [0, 0, 0],
  age: 0,
  life: 1,
  mass: 1,
  size: [size, size],
  spin: spin * RADIANS,
  turn: 0,
  tile: 0,
  shift: [0, 0, 0, 0],
  seed: 0,
  owed: 0,
  depth: 0,
  color,
});

/** 一处发射：攒着的不足一颗的部分，和一共发了几颗 */
class Spout {
  private owed = 0;
  private sent = 0;
  emit(source: DustSource, share: number, make: () => boolean): void {
    if (!(source.rate > 0)) return;
    this.owed += source.rate * share;
    const count = Math.floor(this.owed);
    this.owed -= count;
    for (let i = 0; i < count; i++) {
      if (this.sent >= (source.most ?? Infinity) || !make()) return;
      this.sent++;
    }
  }
}

const isSpray = (one: DustSource | DustSpray): one is DustSpray => !('into' in one);

/** 所有的组，按时间往前推。每组的粒子都在自己节点的坐标里 */
export class DustField {
  readonly grains: Grain[][];
  private readonly spouts = new Map<string, Spout>();
  private readonly by = new Map<number, number>();
  private readonly rounds: number[];
  private time = 0;

  /**
   * @param spray 从一颗身上往外喷烟和火花：第几组、喷什么、那一颗、几颗
   */
  constructor(
    dust: readonly EffectDust[],
    private readonly spray?: (group: number, spray: DustSpray, from: Grain, count: number) => void,
    private readonly random: () => number = Math.random,
  ) {
    this.grains = dust.map(() => []);
    this.rounds = dust.map(({ round }) => round);
  }

  /** 悄悄走到稳定的样子，不往外喷 */
  warm(dust: readonly EffectDust[]): void {
    const lives = dust.flatMap(({ emitters, shown }) =>
      shown === false
        ? []
        : emitters.map(({ rate, ranges }) => (rate > 0 ? (ranges.life?.[1]?.[1] ?? 0) : 0)),
    );
    const seconds = Math.min(WARM_LONGEST, Math.max(0, ...lives) * 1.2);
    for (let at = 0; at < seconds; at += WARM_STEP) this.step(dust, WARM_STEP, true);
  }

  step(dust: readonly EffectDust[], seconds: number, quiet = false): void {
    const dt = Math.min(LONGEST_STEP, seconds);
    this.time += dt;
    // 特效重新开始以后，每组换了新编号
    dust.forEach(({ number, round, shown }, i) => {
      this.by.set(number, i);
      if (shown === false || round !== this.rounds[i]) this.grains[i]!.length = 0;
      this.rounds[i] = round;
    });
    dust.forEach((group, n) => {
      if (group.shown === false) return;
      if (group.still && this.grains[n]!.length === 0) {
        this.grains[n]!.push(...group.still.map(stillGrain));
      }
      group.emitters.forEach((source, i) => this.emit(dust, `${n}:${i}`, source, dt));
    });
    dust.forEach((group, n) => this.move(dust, group, n, dt, quiet));
  }

  private emit(
    dust: readonly EffectDust[],
    key: string,
    source: DustSource,
    share: number,
    from?: Grain,
  ): void {
    const index = this.by.get(source.into);
    if (index === undefined) return;
    const most = Math.min(MOST, dust[index]!.most);
    let spout = this.spouts.get(key);
    if (!spout) this.spouts.set(key, (spout = new Spout()));
    const into = this.grains[index]!;
    spout.emit(source, share, () => {
      if (into.length >= most) return false;
      into.push(grainFrom(source, this.random, from));
      return true;
    });
  }

  private move(
    dust: readonly EffectDust[],
    group: EffectDust,
    n: number,
    dt: number,
    quiet: boolean,
  ) {
    const grains = this.grains[n]!;
    const { forces, death, along: trail } = group;
    let kept = 0;
    // 往自己这一组里加的，下一步再动
    const count = grains.length;
    for (let i = 0; i < count; i++) {
      const grain = grains[i]!;
      if (group.ages) grain.age += dt / Math.max(1e-3, grain.life);
      if (grain.age >= 1) {
        if (death && isSpray(death)) {
          if (!quiet) this.spray?.(n, death, grain, Math.floor(death.rate));
        } else if (death) this.emit(dust, `${n}:death`, death, 1, grain);
        continue;
      }
      grains[kept++] = grain;
      const { at, velocity, mass } = grain;
      if (forces.length > 0) {
        const sum: Vec3 = [0, 0, 0];
        for (const force of forces) {
          const one = forceOn(force, grain, this.time, dt);
          for (let k = 0; k < 3; k++) sum[k]! += one[k]!;
        }
        for (let k = 0; k < 3; k++) velocity[k]! += (sum[k]! / mass) * dt;
      }
      if (group.moves) for (let k = 0; k < 3; k++) at[k]! += velocity[k]! * dt;
      if (!trail) continue;
      if (isSpray(trail)) {
        const moved = trail.density > 0 ? length(velocity) * dt * trail.density : 0;
        grain.owed += trail.rate * dt + Math.min(trail.densest, moved);
        const some = Math.floor(grain.owed);
        grain.owed -= some;
        if (some > 0 && !quiet) this.spray?.(n, trail, grain, some);
      } else this.emit(dust, `${n}:along`, trail, dt, grain);
    }
    // 走这一步时新加的排在后面
    for (let i = count; i < grains.length; i++) grains[kept++] = grains[i]!;
    grains.length = kept;
  }
}

/** 一颗的颜色：两段直线，`middle` 是中间那个颜色在一生里的位置 */
export function tintAt(colors: readonly Vec4[], middle: number, age: number): Vec4 {
  const early = age < middle;
  const t = early ? age / Math.max(1e-3, middle) : (age - middle) / Math.max(1e-3, 1 - middle);
  const [from, to] = early ? [colors[0]!, colors[1]!] : [colors[1]!, colors[2]!];
  return from.map((v, i) => mix(v, to[i]!, t)) as Vec4;
}

// ---- 画 ----

const VERTEX = /* glsl */ `
uniform float uScale, uStretch;
/** 位置；大小、转角、第几格、活过的比例；速度；颜色；贴图错开多少；活了几秒和随机数 */
attribute vec3 at, motion;
attribute vec4 look, tint, shift;
attribute vec2 extra;
varying vec2 vUv;
varying vec4 vTint, vShift;
varying vec3 vLife;
varying float vTile;
void main() {
  float c = cos(look.y), s = sin(look.y);
  vec3 corner = vec3(position.x * c - position.y * s, position.x * s + position.y * c, position.z);
  corner *= look.x * uScale;
  // 沿画面上的速度方向拉长
  vec2 way = (modelViewMatrix * vec4(motion, 0.0)).xy * uStretch;
  float far = length(way);
  if (far > 1e-4) {
    way /= far;
    corner.xy += way * dot(corner.xy, way) * far / max(1e-4, look.x * uScale);
  }
  vec4 view = modelViewMatrix * vec4(at, 1.0);
  view.xyz += corner;
  gl_Position = projectionMatrix * view;
  vUv = uv;
  vTint = tint;
  vShift = shift;
  vTile = look.z;
  vLife = vec3(look.w, extra);
}`;

const HEAD = /* glsl */ `
uniform sampler2D tMaps[4];
varying vec2 vUv;
varying vec4 vTint, vShift;
varying vec3 vLife;
varying float vTile;
`;

const SPRITE_FRAGMENT = /* glsl */ `
${HEAD}
uniform vec2 uScales[2], uSpeeds[2];
uniform float uGrid, uSharp, uReady;
void main() {
  float n = floor(vTile + 0.001);
  vec2 cell = vec2(mod(n, uGrid), mod(floor(n / uGrid), uGrid));
  vec4 ink = texture2D(tMaps[0], (clamp(vUv, 0.01, 0.99) + cell) / uGrid);
  // 贴图是屏幕上的颜色，换成亮度，和星门光束一样
  ink.rgb = pow(ink.rgb, vec3(2.2));
#ifdef TWO
  vec2 from = vUv + vShift.xy;
  vec4 one = texture2D(tMaps[1], from * uScales[0] + uSpeeds[0] * vLife.y);
  vec4 two = texture2D(tMaps[2], (vUv + vShift.zw) * uScales[1] + uSpeeds[1] * vLife.y);
  ink *= vec4(pow(one.rgb * two.rgb, vec3(2.2 * uSharp)), one.a * two.a);
#endif
  float cover = clamp(vTint.a * ink.a, 0.0, 1.0);
  gl_FragColor = vec4(vTint.rgb * ink.rgb * max(cover, uReady), cover);
  ${OUTPUT}
}`;

/** 序列帧：相邻两格一边过渡一边顺着流动图挪，颜色条横着是明暗、竖着是活了多久 */
const FILM_FRAGMENT = /* glsl */ `
${HEAD}
uniform vec2 uCells;
uniform float uStarts, uOpacity;
uniform vec4 uRange, uGlow;
vec2 cellAt(float n, vec2 at) {
  return (clamp(at, 0.01, 0.99) + vec2(mod(n, uCells.x), floor(n / uCells.x))) / uCells;
}
void main() {
  float total = uCells.x * uCells.y;
  float n = vLife.x * total + floor(vLife.z * uStarts);
#ifdef LOOPED
  n = mod(n, total);
  float next = mod(floor(n) + 1.0, total);
#else
  n = min(n, total - 1.0);
  float next = min(floor(n) + 1.0, total - 1.0);
#endif
  float first = floor(n), t = fract(n);
  vec2 leave = (texture2D(tMaps[2], cellAt(first, vUv)).rg - 0.5) * 2.0 * uRange.w;
  vec2 come = (texture2D(tMaps[2], cellAt(next, vUv)).rg - 0.5) * 2.0 * uRange.w;
  vec4 ink = mix(
    texture2D(tMaps[0], cellAt(first, vUv - leave * t)),
    texture2D(tMaps[0], cellAt(next, vUv + come * (1.0 - t))), t);
  float level = max(ink.r, max(ink.g, ink.b));
#ifdef RAMPED
  vec4 paint = texture2D(tMaps[1], vec2(clamp(mix(uRange.x, uRange.y, level), 0.01, 0.99), clamp(vLife.x, 0.01, 0.99)));
  vec3 color = paint.rgb * uRange.z
    + texture2D(tMaps[3], vec2(clamp(mix(uGlow.x, uGlow.y, level), 0.01, 0.99), clamp(vLife.x, 0.01, 0.99))).rgb * uGlow.z;
#else
  vec4 paint = vec4(vTint.rgb * level, vTint.a);
  vec3 color = paint.rgb;
#endif
  float cover = clamp(ink.a * paint.a * uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(color * cover, cover);
  ${OUTPUT}
}`;

/** 厚度方向是时间的立体贴图：颜色通道是发光的部分，透明通道是烟的浓淡 */
const VOLUME_FRAGMENT = /* glsl */ `
${HEAD}
uniform highp sampler3D tVolume;
void main() {
  float age = clamp(vLife.x, 0.0, 1.0);
  vec4 ink = texture(tVolume, vec3(clamp(vUv, 0.01, 0.99), 0.02 + age * 0.96));
  float cover = clamp(ink.a * vTint.a, 0.0, 1.0);
  vec3 paint = texture2D(tMaps[1], vec2(clamp(age, 0.01, 0.99), clamp(1.0 - ink.a, 0.01, 0.99))).rgb;
  gl_FragColor = vec4(vTint.rgb * paint * ink.rgb * cover, cover);
  ${OUTPUT}
}`;

const FRAGMENTS = { sprite: SPRITE_FRAGMENT, film: FILM_FRAGMENT, volume: VOLUME_FRAGMENT };

type Name = 'at' | 'motion' | 'look' | 'tint' | 'shift' | 'extra';
const SIZES: Record<Name, number> = { at: 3, motion: 3, look: 4, tint: 4, shift: 4, extra: 2 };

/** 一组粒子的一种画法 */
class Cloud {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly attributes = {} as Record<Name, InstancedBufferAttribute>;

  constructor(look: DustLook, most: number, shape: BufferGeometry, texture: TextureLookup) {
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(shape.getIndex());
    for (const name of ['position', 'uv']) geometry.setAttribute(name, shape.getAttribute(name));
    geometry.instanceCount = 0;
    for (const [name, size] of Object.entries(SIZES) as [Name, number][]) {
      const made = new InstancedBufferAttribute(new Float32Array(most * size), size);
      made.setUsage(DynamicDrawUsage);
      this.attributes[name] = made;
      geometry.setAttribute(name, made);
    }
    const volume = look.kind === 'volume';
    const defines: Record<string, boolean> =
      look.kind === 'film'
        ? { LOOPED: look.looped, RAMPED: !look.colors }
        : look.kind === 'sprite'
          ? { TWO: Boolean(look.maps[1]) }
          : {};
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        uniforms: {
          tMaps: {
            // 立体贴图不能和平面的放在一起
            value: [0, 1, 2, 3].map(
              (i) => (volume && i === 0 ? undefined : texture(look.maps[i] ?? undefined)) ?? white,
            ),
          },
          ...(volume && { tVolume: { value: texture(look.maps[0] ?? undefined) } }),
          uScale: { value: 1 },
          uStretch: { value: 0 },
          uGrid: { value: 1 },
          uSharp: { value: 1 },
          uReady: { value: 0 },
          uScales: { value: [new Vector2(1, 1), new Vector2(1, 1)] },
          uSpeeds: { value: [new Vector2(), new Vector2()] },
          uCells: { value: new Vector2(1, 1) },
          uStarts: { value: 0 },
          uOpacity: { value: 1 },
          uRange: { value: new Vector4() },
          uGlow: { value: new Vector4() },
        },
        defines: Object.fromEntries(
          Object.entries(defines)
            .filter(([, on]) => on)
            .map(([name]) => [name, '']),
        ),
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        ...(look.blend === 'add' ? ADD : OVER),
        vertexShader: VERTEX,
        fragmentShader: FRAGMENTS[look.kind],
      }),
    );
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  write(look: DustLook, grains: readonly Grain[], order: readonly number[], place: Matrix4): void {
    const { mesh, attributes } = this;
    const { uniforms } = mesh.material;
    mesh.matrix.copy(place);
    mesh.matrixWorldNeedsUpdate = true;
    const { elements: m } = place;
    const grown =
      (Math.hypot(m[0]!, m[1]!, m[2]!) +
        Math.hypot(m[4]!, m[5]!, m[6]!) +
        Math.hypot(m[8]!, m[9]!, m[10]!)) /
      3;
    uniforms.uScale!.value = look.scaled ? grown : 1;
    uniforms.uStretch!.value = look.stretch;
    const colors = look.colors;
    if (look.kind === 'sprite') {
      uniforms.uGrid!.value = look.grid;
      uniforms.uSharp!.value = look.sharp;
      uniforms.uReady!.value = look.ready ? 1 : 0;
      look.scales.forEach((v, i) => (uniforms.uScales!.value as Vector2[])[i]!.fromArray(v));
      look.speeds.forEach((v, i) => (uniforms.uSpeeds!.value as Vector2[])[i]!.fromArray(v));
    } else if (look.kind === 'film') {
      (uniforms.uCells!.value as Vector2).fromArray(look.grid);
      uniforms.uStarts!.value = look.starts;
      uniforms.uOpacity!.value = look.opacity;
      (uniforms.uRange!.value as Vector4).fromArray(look.range);
      (uniforms.uGlow!.value as Vector4).fromArray(look.glow);
    }
    const count = Math.min(order.length, attributes.at.count);
    for (let i = 0; i < count; i++) {
      const grain = grains[order[i]!]!;
      const spent = grain.age * grain.life;
      attributes.at.setXYZ(i, ...grain.at);
      attributes.motion.setXYZ(i, ...grain.velocity);
      attributes.look.setXYZW(
        i,
        mix(...grain.size, grain.age),
        grain.spin + grain.turn * spent,
        grain.tile,
        grain.age,
      );
      if (colors) {
        const tint = tintAt(colors, look.middle ?? 0.5, grain.age);
        if (look.kind === 'sprite') look.tint.forEach((v, k) => (tint[k]! *= v));
        grain.color?.forEach((v, k) => (tint[k]! *= v));
        attributes.tint.setXYZW(i, ...tint);
      }
      attributes.shift.setXYZW(i, ...grain.shift);
      attributes.extra.setXY(i, spent, grain.seed);
    }
    mesh.geometry.instanceCount = count;
    for (const attribute of Object.values(attributes)) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}

/** 边长 1 的方片，贴图左上角是 (0, 0) */
const sheet = (() => {
  const geometry = new InstancedBufferGeometry();
  const corners = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(corners), 3));
  geometry.setAttribute('uv', new BufferAttribute(Float32Array.of(0, 1, 1, 1, 1, 0, 0, 0), 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
})();

const view = new Matrix4();
const place = new Matrix4();

/** 一个模型的全部老式粒子 */
export class Dust {
  readonly group = new Group();
  private readonly field: DustField;
  private readonly clouds: Cloud[][];
  private follow?: Follow;
  private last?: number;

  /**
   * @param shapeOf 不是方片的那几种形状
   * @param sparks 身上冒出来的烟和火花归它画
   */
  constructor(
    private dust: readonly EffectDust[],
    shapeOf: (item: EffectDust) => BufferGeometry,
    texture: TextureLookup,
    sparks?: ParticleField,
  ) {
    this.clouds = dust.map((item) =>
      item.looks.map((look) => {
        const most = Math.max(1, Math.min(MOST, item.most));
        const cloud = new Cloud(look, most, item.geometry ? shapeOf(item) : sheet, texture);
        this.group.add(cloud.mesh);
        return cloud;
      }),
    );
    this.field = new DustField(dust, (n, spray, grain, count) => {
      const item = this.dust[n]!;
      sparks?.burst(spray, this.placed(item), grain, spray.carry, count);
    });
  }

  private placed(item: EffectDust): Matrix4 {
    place.fromArray(item.matrix);
    return this.follow ? place.premultiply(carried(item, this.follow).clone()) : place;
  }

  get busy(): boolean {
    return this.field.grains.some((grains) => grains.length > 0);
  }

  use(dust: readonly EffectDust[]): void {
    this.dust = dust;
  }

  update(seconds: number, camera: Camera, follow?: Follow): void {
    this.follow = follow;
    if (this.dust.length === 0) return;
    if (this.last === undefined) this.field.warm(this.dust);
    else if (seconds > this.last) this.field.step(this.dust, seconds - this.last);
    this.last = seconds;
    this.dust.forEach((item, n) => {
      const clouds = this.clouds[n]!;
      const grains = this.field.grains[n]!;
      const visible = item.shown !== false && grains.length > 0;
      for (const { mesh } of clouds) mesh.visible = visible;
      if (!visible || clouds.length === 0) return;
      const at = this.placed(item);
      const order = grains.map((_, i) => i);
      if (item.sorted && grains.length > 1) {
        // 远的先画
        const { elements: m } = view.multiplyMatrices(camera.matrixWorldInverse, at);
        for (const grain of grains) {
          grain.depth = m[2]! * grain.at[0] + m[6]! * grain.at[1] + m[10]! * grain.at[2];
        }
        order.sort((a, b) => grains[a]!.depth - grains[b]!.depth);
      }
      clouds.forEach((cloud, i) => cloud.write(item.looks[i]!, grains, order, at));
    });
  }
}
