/**
 * 舰船附带的灯光和特效：探照灯、补光灯、光斑和涂装的动态部件。
 * 位置、颜色、大小和变化都来自客户端配方（见 scripts/model-preview/effects.mjs），着色器没有公开，画法是近似的。
 */
import {
  AddEquation,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DataTexture,
  DoubleSide,
  FloatType,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix3,
  Matrix4,
  Mesh,
  NearestFilter,
  OneFactor,
  OneMinusDstColorFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor,
} from 'three';
import { hullMaterial, type TextureLookup } from './materials';
import {
  type EffectBeam,
  type EffectFlare,
  type EffectLight,
  type EffectMesh,
  type EffectPart,
  type EffectState,
  type EffectTraffic,
  type HullEngines,
  type Loops,
  meshKey,
  type Vec3,
} from './modelApi';
import { type Routes, spotsKey } from './traffic';

/** 小灯照在船体上的亮度，对照游戏截图定的 */
const LAMP_LEVEL = 0.6;
const FLARE_LEVEL = 0.07;
/** 两层贴图相乘后比这暗的，颜色不可信，按灰的算 */
const NOISE_FLOOR = 0.06;
/** 每盏灯在数据贴图里占几格 */
const TEXELS = 4;

type Clock = { value: number };
/** 骨骼编号 → 从没变形的位置到现在的位置；没有骨骼动画的船不传 */
export type Follow = (bone: number | undefined) => Matrix4;

const around = new Matrix4();
const place = new Matrix4();
/** 灯、光斑、面片从没变形的位置到现在的位置 */
export const carried = (item: EffectPart, follow: Follow): Matrix4 => {
  const moved = follow(item.bone);
  if (!item.around) return moved;
  around.fromArray(item.around);
  return place.copy(around).invert().premultiply(moved).premultiply(around);
};

/** 数字或一层层的数字数组 */
type Sample = number | readonly Sample[];
const isSample = (value: unknown): value is Sample =>
  typeof value === 'number' || (Array.isArray(value) && value.every(isSample));

/** 一步的变化比前后两步都大这么多倍，就是跳过去的（闪一下、从头再来），不过渡 */
const JUMP = 4;

/** 每个数各看各的：几层贴图可以在相邻的两步里先后从头再来 */
const mixOf = (before: Sample, from: Sample, to: Sample, after: Sample, t: number): Sample => {
  if (typeof from !== 'number') {
    const at = (value: Sample, i: number) => (value as Sample[])[i]!;
    return from.map((v, i) => mixOf(at(before, i), v, at(to, i), at(after, i), t));
  }
  const step = (to as number) - from;
  const around = Math.max(
    Math.abs(from - (before as number)),
    Math.abs((after as number) - (to as number)),
  );
  return Math.abs(step) > JUMP * around ? from : from + step * t;
};

/**
 * 两次采样之间按时间过渡。长的循环每秒只采 6 到 16 次样，直接换会一顿一顿的。
 * 开关一类的量、突然的跳变照旧直接换。
 */
export function sampleAt(field: string, values: readonly unknown[], share: number): unknown {
  const count = values.length;
  const at = (share - Math.floor(share)) * count;
  const index = Math.min(count - 1, Math.floor(at));
  const pick = (offset: number) => values[(index + offset + count) % count];
  const [from, to] = [pick(0), pick(1)];
  // 贴图取哪一格是一格一格换的，中间值会露出旁边那格
  if (field === 'transforms' || !isSample(from) || !isSample(to)) return from;
  // 序列帧播到哪里只看小数部分，绕过一圈时走近的那一边
  if (field === 'at' && typeof from === 'number' && typeof to === 'number') {
    const step = to - from;
    return from + (step - Math.round(step)) * (at - index);
  }
  return mixOf(pick(-1) as Sample, from, to, pick(2) as Sample, at - index);
}

/** 这一刻的样子：会变化的量换成采样值 */
export const nowOf = <T extends { loops?: Loops }>(item: T, seconds: number): T => {
  if (!item.loops) return item;
  const changed = Object.entries(item.loops).map(([field, { period, values }]) => [
    field,
    sampleAt(field, values, seconds / period),
  ]);
  return { ...item, ...Object.fromEntries(changed) };
};

/** 0 到 1 之间平滑的随机起伏 */
const flicker = (at: number): number => {
  const random = (n: number) => {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };
  const whole = Math.floor(at);
  const t = at - whole;
  return random(whole) + (random(whole + 1) - random(whole)) * t * t * (3 - 2 * t);
};

export interface LampUniforms {
  tLamps: { value: DataTexture };
  tLampProfiles: { value: DataTexture };
  uLamps: { value: number };
  /** 船体用哪套灯光和明暗：1 是信息窗口的，0 是天空盒和展示场景的 */
  uStudio: { value: number };
}

const dataTexture = (width: number, height: number): DataTexture => {
  const texture = new DataTexture(
    new Float32Array(width * height * 4),
    width,
    height,
    RGBAFormat,
    FloatType,
  );
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
};

const engineLights = ({ nozzles, lamp }: HullEngines): EffectLight[] =>
  !lamp
    ? []
    : nozzles.map(({ transform, lamp: scale }) => {
        const matrix = new Matrix4().fromArray(transform);
        const size = new Vector3().setFromMatrixScale(matrix);
        const reach = Math.max(size.x, size.y) * scale;
        return {
          position: new Vector3(0, 0, -lamp.offset).applyMatrix4(matrix).toArray(),
          direction: [0, 0, -1],
          color: lamp.color[0],
          radius: lamp.radius[0] * reach,
          innerRadius: 0,
          noise: lamp.noise,
          engine: { radius: lamp.radius[1] * reach, color: lamp.color[1] },
        };
      });

/** 喷口的灯抖动时的种子从这里往后排，不和特效的灯重复 */
const ENGINE_SEED = 1000;
const lampAt = new Vector3();
const lampTo = new Vector3();

/** 照亮船体的小灯，存成一张数据贴图给船体材质用。每次画面只写亮着的：材质对每个像素都要数一遍 */
export class Lamps {
  readonly uniforms: LampUniforms;
  private lights: readonly EffectLight[] = [];
  private readonly data: Float32Array;
  private readonly texture: DataTexture;
  /** 配光曲线的路径 → 第几行 */
  private readonly rows: ReadonlyMap<string, number>;
  private readonly engines: EffectLight[];
  private gain = 0;
  private warped = 0;
  /** 关掉时船体不受这些灯影响 */
  on = true;

  /**
   * @param most 清单里一共有几盏灯
   * @param profiles 配光曲线，路径 → 亮度
   */
  constructor(most: number, profiles: Record<string, number[]>, engines?: HullEngines) {
    this.engines = engines ? engineLights(engines) : [];
    this.texture = dataTexture(TEXELS, Math.max(1, most + this.engines.length));
    this.data = this.texture.image.data as unknown as Float32Array;
    const levels = Object.values(profiles);
    this.rows = new Map(Object.keys(profiles).map((path, row) => [path, row]));
    const curves = dataTexture(levels[0]?.length ?? 1, Math.max(1, levels.length));
    levels
      .flat()
      .forEach((level, i) => ((curves.image.data as unknown as Float32Array)[i * 4] = level));
    this.uniforms = {
      tLamps: { value: this.texture },
      tLampProfiles: { value: curves },
      uLamps: { value: 0 },
      uStudio: { value: 0 },
    };
  }

  /** 喷口的灯跟着火焰走 */
  thrust(gain: number, warped: number): void {
    this.gain = gain;
    this.warped = warped;
  }

  /** 换成这一刻的清单，`update` 时才写进贴图 */
  use(lights: readonly EffectLight[]): void {
    this.lights = lights;
  }

  /** `follow`：船体在动，跟着骨骼走 */
  update(seconds: number, follow?: Follow): void {
    let lit = 0;
    const write = (light: EffectLight, seed: number) => {
      if (this.write(lit, light, seed, seconds, follow)) lit++;
    };
    if (!this.on) {
      this.uniforms.uLamps.value = 0;
      return;
    }
    this.lights.forEach(write);
    this.engines.forEach((light, i) => write(light, ENGINE_SEED + i));
    this.uniforms.uLamps.value = lit;
    this.texture.needsUpdate = true;
  }

  private fired(light: EffectLight): EffectLight {
    if (!light.engine) return light;
    const { radius, color } = light.engine;
    const mix = (from: number, to: number) => from + (to - from) * this.warped;
    return {
      ...light,
      radius: mix(light.radius, radius) * this.gain,
      color: light.color.map((value, i) => mix(value, color[i]!)) as Vec3,
    };
  }

  /** 写到第 `row` 行；灭着的不写，返回 false。`seed` 是原来的序号，别的灯亮灭时抖动不会跳 */
  private write(
    row: number,
    source: EffectLight,
    seed: number,
    seconds: number,
    follow?: Follow,
  ): boolean {
    const light = this.fired(nowOf(source, seconds));
    if (light.shown === false || !(light.radius > 0) || light.color.every((v) => v === 0)) {
      return false;
    }
    const cone = light.cone?.map((degrees) => Math.cos((degrees * Math.PI) / 180));
    const noise = light.noise ? flicker(seconds * light.noise[1] + seed * 7.3) * light.noise[0] : 1;
    // 和客户端一样，亮度还要乘半径
    const level = LAMP_LEVEL * light.radius * noise;
    lampAt.fromArray(light.position);
    lampTo.fromArray(light.direction);
    if (follow) {
      const moved = carried(light, follow);
      lampAt.applyMatrix4(moved);
      lampTo.transformDirection(moved);
    }
    this.data.set(
      [
        ...lampAt.toArray(),
        light.radius,
        ...light.color.map((value) => value * level),
        light.innerRadius,
        ...lampTo.toArray(),
        cone?.[0] ?? 0,
        cone?.[1] ?? 0,
        (light.profile !== undefined ? this.rows.get(light.profile) : undefined) ?? -1,
        0,
        0,
      ],
      row * TEXELS * 4,
    );
    return true;
  }
}

/** 叠加发光：只加亮度，不动画布的透明度 */
export const ADD = {
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneFactor,
  blendSrcAlpha: ZeroFactor,
  blendDstAlpha: OneFactor,
} as const;
/** 越叠越接近白，但不会截断 */
export const SCREEN = { ...ADD, blendSrc: OneMinusDstColorFactor } as const;
/** 按透明度盖住后面的，颜色已经乘过 */
export const OVER = {
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
} as const;

/** 画在透明的画布上再叠到别处时，有多亮就有多不透明 */
const ON_CANVAS = /* glsl */ `
#ifdef ON_CANVAS
gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
#endif
`;
export const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
${ON_CANVAS}`;
/** 有多亮就盖住后面多少，所以不会出现黑片。要放在色调映射之后 */
const COVER = /* glsl */ `
gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
`;

// ---- 光斑：总对着镜头的方片，中间最亮 ----

class Flares {
  readonly mesh: Mesh;
  private readonly attributes: Record<
    'at' | 'size' | 'tint' | 'facing' | 'kind',
    InstancedBufferAttribute
  >;

  /** 每个光斑现在的位置和朝向 */
  private readonly places: Vector3[];
  private readonly flares: EffectFlare[];
  /** 换过、还没写的 */
  private readonly fresh = new Set<number>();

  /** @param wide 两边都比这大的画在船体后面 */
  constructor(
    flares: readonly EffectFlare[],
    private readonly wide = Infinity,
  ) {
    this.flares = [...flares];
    this.places = flares.flatMap((flare) => [
      new Vector3(...flare.position),
      new Vector3(...(flare.facing ?? [0, 0, 1])),
    ]);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(Float32Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0), 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = flares.length;
    const make = (size: number) =>
      new InstancedBufferAttribute(new Float32Array(flares.length * size), size);
    this.attributes = { at: make(3), size: make(2), tint: make(3), facing: make(4), kind: make(2) };
    for (const [name, value] of Object.entries(this.attributes)) geometry.setAttribute(name, value);
    flares.forEach((_, i) => this.write(i, 0));
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        ...SCREEN,
        vertexShader: /* glsl */ `
/** 形状：0 普通，1 柔和，2 探照灯；第二个数是 1 的画在船体后面 */
attribute vec2 kind;
varying float vKind;
attribute vec3 at, tint;
attribute vec2 size;
/** 朝向；第四个数：0 哪边看都一样，1 对着镜头才亮，2 对着镜头才大 */
attribute vec4 facing;
varying vec2 vCorner;
varying vec3 vTint;
void main() {
  vec3 world = (modelMatrix * vec4(at, 1.0)).xyz;
  float ahead = max(0.0, dot(normalize(cameraPosition - world), facing.xyz));
  vec2 extent = size * 0.5 * (facing.w > 1.5 ? ahead * ahead : 1.0);
  vTint = tint * (facing.w > 0.5 && facing.w < 1.5 ? ahead : 1.0);
  vCorner = position.xy;
  vKind = kind.x;
  vec4 view = viewMatrix * vec4(world, 1.0);
  // 灯在船体表面上，往镜头方向挪一点，免得被表面切掉一半
  view.xyz *= 1.0 - min(0.2, 0.25 * min(extent.x, extent.y) / length(view.xyz));
  view.xy += position.xy * extent;
  gl_Position = projectionMatrix * view;
  if (kind.y > 0.5) gl_Position.z = gl_Position.w * 0.99999;
}`,
        fragmentShader: /* glsl */ `
varying vec2 vCorner;
varying vec3 vTint;
varying float vKind;
void main() {
  float r = dot(vCorner, vCorner);
  if (r >= 1.0) discard;
  // 中间一小点很亮，外面一圈淡淡的光晕；柔和的那种是从两张游戏截图里量出来的，
  // 探照灯的照客户端贴图 whitesharp.dds 的形状
  float away = sqrt(r);
  float level = vKind > 1.5
    ? pow(0.12 / (away + 0.12) * (1.0 - away), 2.2)
    : vKind > 0.5
    ? pow(1.0 - away, 4.0)
    : (1.0 / (r + 0.012) - 1.0 / 1.012) * (1.0 - r) * ${FLARE_LEVEL.toFixed(2)};
  gl_FragColor = vec4(vTint * level, 1.0);
  ${OUTPUT}
}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  use(flares: readonly EffectFlare[]): void {
    flares.forEach((flare, i) => {
      if (flare === this.flares[i]) return;
      this.flares[i] = flare;
      this.places[i * 2]!.fromArray(flare.position);
      this.places[i * 2 + 1]!.fromArray(flare.facing ?? [0, 0, 1]);
      this.fresh.add(i);
    });
  }

  update(seconds: number, follow?: Follow): void {
    let changed = false;
    this.flares.forEach((flare, i) => {
      if (!follow && !flare.loops && !this.fresh.has(i)) return;
      this.write(i, seconds, follow);
      changed = true;
    });
    this.fresh.clear();
    if (!changed) return;
    for (const attribute of Object.values(this.attributes)) attribute.needsUpdate = true;
  }

  private write(index: number, seconds: number, follow?: Follow): void {
    const flare = nowOf(this.flares[index]!, seconds);
    if (follow) {
      const moved = carried(flare, follow);
      this.places[index * 2]!.fromArray(flare.position).applyMatrix4(moved);
      this.places[index * 2 + 1]!.fromArray(flare.facing ?? [0, 0, 1]).transformDirection(moved);
    }
    const { at, size, tint, facing, kind } = this.attributes;
    const behind = flare.behind ?? Math.min(...flare.size) > this.wide;
    kind.set([flare.sharp ? 2 : flare.soft ? 1 : 0, behind ? 1 : 0], index * 2);
    at.set(this.places[index * 2]!.toArray(), index * 3);
    size.set(flare.shown === false ? [0, 0] : flare.size, index * 2);
    tint.set(flare.color, index * 3);
    facing.set(
      [...this.places[index * 2 + 1]!.toArray(), flare.facing ? (flare.shrink ? 2 : 1) : 0],
      index * 4,
    );
  }
}

// ---- 面片 ----

/** 读面片的二进制（decode.mjs 的 decodeEffectMesh），只留指定的分区 */
export function readMesh(buffer: ArrayBuffer, first: number, count: number): BufferGeometry {
  const [vertices, indices, areas] = new Uint32Array(buffer, 0, 3) as unknown as number[];
  const ranges = new Uint32Array(buffer, 12, areas! * 2);
  let offset = 12 + ranges.byteLength;
  const geometry = new BufferGeometry();
  for (const [name, size] of [
    ['position', 3],
    ['normal', 3],
    ['tangentDir', 4],
    ['uv', 2],
  ] as const) {
    const values = new Float32Array(buffer, offset, vertices! * size);
    offset += values.byteLength;
    geometry.setAttribute(name, new BufferAttribute(values.slice(), size));
  }
  const all = new Uint32Array(buffer, offset, indices);
  const wanted: number[] = [];
  for (let area = first; area < Math.min(areas!, first + count); area++) {
    const start = ranges[area * 2]! * 3;
    for (const index of all.subarray(start, start + ranges[area * 2 + 1]! * 3)) wanted.push(index);
  }
  return geometry.setIndex(wanted);
}

const PLACED_VERTEX = /* glsl */ `
uniform mat4 uPlace;
uniform bool uTurn;
varying vec2 vUv;
varying vec3 vNormalDir, vToEye;
void main() {
  vUv = uv;
  vec3 world;
  if (uTurn) {
    // 绕自己的 y 轴转，宽的一面总对着镜头
    vec3 axis = normalize(uPlace[1].xyz);
    vec3 side = normalize(cross(axis, cameraPosition - uPlace[3].xyz) + vec3(1e-6));
    vNormalDir = cross(side, axis);
    world = uPlace[3].xyz + uPlace[1].xyz * position.y
      + side * position.x * length(uPlace[0].xyz) + vNormalDir * position.z * length(uPlace[2].xyz);
  } else {
    world = (uPlace * vec4(position, 1.0)).xyz;
    vNormalDir = transpose(inverse(mat3(uPlace))) * normal;
  }
  vToEye = cameraPosition - world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

/** 正对和侧对镜头时的明暗，见配方的 `fresnel` */
const EDGE = /* glsl */ `
float edgeLevel() {
  float facing = abs(dot(normalize(vNormalDir), normalize(vToEye)));
  return max(0.0, uFresnel.z
    + abs(uFresnel.y) * pow(max(1e-4, uFresnel.y < 0.0 ? facing : 1.0 - facing), uFresnel.x));
}`;

/**
 * 查颜色条：只用最清楚的一级，不碰到边。浓淡在相邻像素之间跳得大时，显卡会改用缩小了的几级，
 * 而贴图是接起来重复的，一头的颜色就混进另一头，烟的轮廓上出现一圈浅色的细线
 */
export const RAMP = /* glsl */ `
vec4 rampAt(sampler2D ramp, vec2 at) {
  vec2 edge = 0.5 / vec2(textureSize(ramp, 0));
  return textureLod(ramp, clamp(at, edge, 1.0 - edge), 0.0);
}`;

/** 两三层贴图相乘，再乘遮罩、颜色和边缘的明暗 */
const LAYERS_FRAGMENT = /* glsl */ `
uniform sampler2D tLayers[4];
uniform vec4 uTransform[4], uScroll[4];
uniform vec3 uColor, uFresnel;
uniform float uTime;
uniform bool uOver, uSrgb, uHot;
varying vec2 vUv;
varying vec3 vNormalDir, vToEye;
${EDGE}
vec2 layerAt(int n) {
  return vUv * uTransform[n].zw + uTransform[n].xy + fract(uScroll[n].xy * uTime) + uScroll[n].zw;
}
/** 特效模型的贴图，数值直接当亮度用；船体配方里的面片要按 sRGB 换算。都是对照游戏画面确定的 */
vec3 layer(int n, sampler2D map) {
  vec4 ink = texture2D(map, layerAt(n));
  // 只加亮的面片，每层还要乘自己的透明通道（对着 Oracle 的极光和 Jita 站的广告牌定的）；没有透明通道的读出来是 1
  return (uSrgb ? pow(ink.rgb, vec3(2.2)) : ink.rgb) * (uOver ? 1.0 : ink.a);
}
void main() {
  float edge = edgeLevel();
  vec3 color = layer(0, tLayers[0]) * layer(1, tLayers[1]) * layer(3, tLayers[3]);
  if (uOver) {
    vec4 ink = texture2D(tLayers[2], layerAt(2));
    // 淡出写在透明通道里；没有透明通道的贴图读出来是 1，用颜色
    float mask = min(max(ink.r, max(ink.g, ink.b)), ink.a);
    #ifdef ON_CANVAS
    // 地图上还要乘几十到几百倍：遮罩里渐变的一大半都会顶到最亮，光片就成了方的，先按 sRGB 换算
    if (uHot) mask = pow(mask, 2.2);
    #endif
    // 很暗的地方只剩压缩噪点的颜色，放大前去掉
    float raw = max(color.r, max(color.g, color.b));
    float clean = min(1.0, raw / ${NOISE_FLOOR.toFixed(2)});
    color = mix(vec3(raw), color, clean * clean);
    gl_FragColor = vec4(color * mask * uColor * edge, 1.0);
  } else {
    // 遮罩也再乘一次自己的透明通道，闪电的细丝才细（对着娜迦的机库截图定的）
    vec4 ink = texture2D(tLayers[2], layerAt(2));
    gl_FragColor = vec4(color * min(ink.rgb, vec3(ink.a)) * ink.a * uColor * edge, 1.0);
  }
  ${OUTPUT}
  if (uOver) {
    ${COVER}
  }
}`;

/**
 * 序列帧：灰度图按颜色条上色。相邻两格按时间过渡；取样不越过这一格的边，
 * 否则面片四周会带出旁边那格的一条线。
 */
const FLIPBOOK_FRAGMENT = /* glsl */ `
${RAMP}
uniform sampler2D tFrames, tRamp;
uniform vec2 uGrid;
uniform float uAt;
uniform vec3 uFresnel;
varying vec2 vUv;
varying vec3 vNormalDir, vToEye;
${EDGE}
vec4 frame(float n, vec2 at, float lod) {
  vec2 cell = vec2(mod(n, uGrid.x), floor(n / uGrid.x));
  return textureLod(tFrames, (at + cell) / uGrid, lod);
}
void main() {
  vec2 texels = vec2(textureSize(tFrames, 0)) / uGrid;
  vec2 dx = dFdx(vUv) * texels, dy = dFdy(vUv) * texels;
  float lod = clamp(0.5 * log2(max(dot(dx, dx), dot(dy, dy))), 0.0, log2(min(texels.x, texels.y)) - 2.0);
  vec2 edge = 0.5 * exp2(ceil(lod)) / texels;
  // 刚好铺满一格的，抗锯齿会取到面片外一点点，那里也算边上
  vec2 slack = fwidth(vUv);
  vec2 inside = step(-slack, vUv) * step(vUv, 1.0 + slack);
  vec2 at = clamp(mix(fract(vUv), clamp(vUv, 0.0, 1.0), inside), edge, 1.0 - edge);
  float total = uGrid.x * uGrid.y;
  float n = fract(uAt) * total;
  float first = mod(floor(n), total);
  vec4 ink = mix(frame(first, at, lod), frame(mod(first + 1.0, total), at, lod), fract(n));
  float level = max(ink.r, max(ink.g, ink.b));
  #ifdef ON_CANVAS
  // 按 sRGB 换算，不然中间一大片都顶到最亮，看不出形状
  level = pow(level, 2.2);
  #endif
  gl_FragColor = vec4(rampAt(tRamp, vec2(level, 0.5)).rgb * level * edgeLevel(), 1.0);
  ${OUTPUT}
}`;

/** 没有贴图的光斑多亮。对着 typeID 16 星门的截图定的 */
const SPOT_LEVEL = 0.25;
/** 不受光的一张贴图，和圆形的光斑 */
const FLAT_FRAGMENT = /* glsl */ `
${RAMP}
uniform sampler2D tMap;
uniform vec4 uMove;
uniform vec3 uColor, uOuter;
uniform float uCover;
uniform bool uRound, uSpot, uOver;
varying vec2 vUv;
void main() {
  float r = 2.0 * length(vUv - 0.5);
  if (uRound && r >= 1.0) discard;
  if (uSpot) {
    // 中间那点和一般的光斑同一种形状，外圈散得更开
    vec3 light = uColor * (1.0 / (r * r + 0.012) - 1.0 / 1.012) + uOuter * (1.0 / (r + 0.05) - 1.0 / 1.05);
    gl_FragColor = vec4(light * (1.0 - r * r) * ${SPOT_LEVEL.toFixed(2)}, 1.0);
  } else {
    vec4 ink = uRound ? rampAt(tMap, vec2(r, 0.5)) : texture2D(tMap, vUv * uMove.zw + uMove.xy);
    float cover = uOver ? ink.a * uCover : 1.0;
    gl_FragColor = vec4(ink.rgb * uColor * (uOver ? cover : ink.a), cover);
  }
  ${OUTPUT}
}`;

/** 立体贴图裹着的壳，参数的用途和 materials.ts 的 `overlayMaterial` 一样 */
const SHELL_VERTEX = PLACED_VERTEX.replace(
  'void main() {',
  'varying vec3 vAt;\nvoid main() {\n  vAt = position;',
);
const SHELL_FRAGMENT = /* glsl */ `
uniform highp sampler3D tVolume;
uniform sampler2D tMask;
uniform vec4 uLayers[2], uMaskScroll;
uniform vec3 uDrifts[2], uColor, uFresnel, uCenter;
uniform float uCover;
uniform bool uOver;
uniform vec2 uMaskScale;
uniform float uTime;
varying vec3 vAt, vNormalDir, vToEye;
${EDGE}
vec4 volume(int n) {
  return texture(tVolume, vAt * uLayers[n].x + uLayers[n].yzw + fract(uDrifts[n] * uTime));
}
void main() {
  vec2 at = length(vAt - uCenter) * uMaskScale + fract(uMaskScroll.xy * uTime) + uMaskScroll.zw;
  float ink = volume(0).r * volume(1).a;
  float level = edgeLevel() * texture2D(tMask, at).r;
  gl_FragColor = vec4(uColor * pow(ink, 2.2) * level, uOver ? clamp(uCover * ink * level, 0.0, 1.0) : 1.0);
  ${OUTPUT}
}`;

/** 光雾：看视线离中心多近。着色器没有公开，画法是按配方的参数推的 */
const HAZE_VERTEX = /* glsl */ `
uniform mat4 uPlace;
varying vec3 vAt, vEye;
void main() {
  vAt = position;
  vEye = (inverse(uPlace) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * uPlace * vec4(position, 1.0);
  // 整团按中心的远近和船体比前后，往镜头方向挪一点，免得船体把它切成两半
  vec4 center = viewMatrix * uPlace[3];
  float reach = 0.25 * min(length(uPlace[0].xyz), min(length(uPlace[1].xyz), length(uPlace[2].xyz)));
  center.z = min(center.z + reach, center.z * 0.1);
  vec4 flat_ = projectionMatrix * center;
  gl_Position.z = flat_.z / flat_.w * gl_Position.w;
}`;
const HAZE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uFalloff;
uniform vec2 uSource;
varying vec3 vAt, vEye;
void main() {
  vec3 ray = normalize(vAt - vEye);
  // 视线离中心最近的一点，边缘是 1
  float r = 2.0 * length(vEye - ray * dot(vEye, ray));
  if (r >= 1.0) discard;
  float level = pow(1.0 - r * r, uFalloff);
  float core = uSource.x > 0.0 ? max(0.0, 1.0 - r / uSource.x) : 0.0;
  gl_FragColor = vec4(uColor * level * (1.0 + uSource.y * core * core), 1.0);
  ${OUTPUT}
}`;

export const white = (() => {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
})();

/** 光片最多把贴图放大几倍：颜色乘边缘的强弱，会变的取最大的 */
const HOT_FROM = 2;
export function gainOf({
  color,
  fresnel,
  loops,
}: Pick<Extract<EffectMesh, { kind: 'layers' }>, 'color' | 'fresnel' | 'loops'>): number {
  const all = <T>(field: string, now: T) => [now, ...((loops?.[field]?.values ?? []) as T[])];
  const most = (values: number[]) => Math.max(...values.map(Math.abs));
  return most(all('color', color).flat()) * most(all('fresnel', fresnel).map(([, gain]) => gain!));
}

const four = (values: number[] | undefined) => new Vector4(...(values ?? [0, 0, 0, 0]));

class Panel {
  readonly mesh: Mesh;
  private readonly uniforms: ShaderMaterial['uniforms'] = {};
  private readonly moved = new Matrix4();
  /** 实物的形状已经摆好了一次，把那一次倒回去 */
  private readonly back = new Matrix4();
  /** 换过、还没写 */
  private fresh = true;

  constructor(
    private item: EffectMesh,
    shape: BufferGeometry,
    texture: TextureLookup,
    time: Clock,
    lamps: LampUniforms,
  ) {
    if (item.kind === 'surface') {
      const start = new Matrix4().fromArray(item.matrix);
      // 一开始缩成一点的没法倒回去，不先摆
      if (Math.abs(start.determinant()) < 1e-9) start.identity();
      this.back.copy(start).invert();
      this.mesh = new Mesh(
        placed(shape, start),
        hullMaterial(
          {
            index: 0,
            count: 1,
            type: item.opaque ? 'Primary' : 'Glass',
            heat: false,
            patterned: false,
            materials: item.materials,
            glow: item.glow,
            textures: item.textures,
          },
          [],
          texture,
          lamps,
        ),
      );
      this.mesh.matrixAutoUpdate = false;
      return;
    }
    if (item.kind === 'haze') {
      this.uniforms = {
        uPlace: { value: new Matrix4() },
        uColor: { value: new Vector3(...item.color) },
        uFalloff: { value: item.falloff },
        uSource: { value: new Vector2(...item.source) },
      };
      this.mesh = new Mesh(
        shape,
        new ShaderMaterial({
          uniforms: this.uniforms,
          transparent: true,
          depthWrite: false,
          side: BackSide,
          ...ADD,
          vertexShader: HAZE_VERTEX,
          fragmentShader: HAZE_FRAGMENT,
        }),
      );
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 5;
      this.write(0);
      return;
    }
    const map = (path: string | null | undefined): Texture => texture(path ?? undefined) ?? white;
    if (item.kind === 'flat' || item.kind === 'shell') {
      const flat = item.kind === 'flat';
      this.uniforms = {
        uPlace: { value: new Matrix4() },
        uTurn: { value: item.billboard ?? false },
        uColor: { value: new Vector3() },
        uCover: { value: 1 },
        uOver: { value: item.blend === 'over' },
        ...(item.kind === 'flat'
          ? {
              tMap: { value: map(item.maps[0]) },
              uMove: { value: new Vector4() },
              uOuter: { value: new Vector3() },
              uRound: { value: item.round ?? false },
              uSpot: { value: item.maps[0] === null },
            }
          : {
              // 立体贴图没下载到就空着，不能用平面的白图顶替
              tVolume: { value: texture(item.maps[0] ?? undefined) ?? null },
              tMask: { value: map(item.maps[1]) },
              uFresnel: { value: new Vector3() },
              uLayers: { value: item.layers.map(four) },
              uDrifts: { value: item.drifts.map((drift) => new Vector3(...drift)) },
              uCenter: { value: new Vector3(...item.mask.center) },
              uMaskScale: { value: new Vector2(...item.mask.scale) },
              uMaskScroll: { value: four(item.mask.scroll) },
              uTime: time,
            }),
      };
      const solid = item.blend === 'solid';
      this.mesh = new Mesh(
        shape,
        new ShaderMaterial({
          uniforms: this.uniforms,
          transparent: !solid,
          depthWrite: solid,
          side: DoubleSide,
          ...(solid ? {} : item.blend === 'over' ? OVER : SCREEN),
          vertexShader: flat ? PLACED_VERTEX : SHELL_VERTEX,
          fragmentShader: flat ? FLAT_FRAGMENT : SHELL_FRAGMENT,
        }),
      );
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = solid ? 0 : item.blend === 'add' ? 5 : 4;
      this.write(0);
      return;
    }
    this.uniforms = {
      uPlace: { value: new Matrix4() },
      uTurn: { value: item.billboard ?? false },
      uFresnel: { value: new Vector3() },
      ...(item.kind === 'layers'
        ? {
            tLayers: { value: item.maps.map(map) },
            uTransform: { value: item.transforms.map(four) },
            uScroll: { value: item.scrolls.map(four) },
            uColor: { value: new Vector3() },
            uOver: { value: item.blend !== 'add' },
            uSrgb: { value: item.srgb ?? false },
            uHot: { value: gainOf(item) >= HOT_FROM },
            uTime: time,
          }
        : {
            tFrames: { value: map(item.maps[0]) },
            tRamp: { value: map(item.maps[1]) },
            uGrid: { value: new Vector2(...item.frames) },
            uAt: { value: 0 },
          }),
    };
    this.mesh = new Mesh(
      shape,
      new ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        ...(item.kind === 'layers' && item.blend !== 'add' ? OVER : SCREEN),
        vertexShader: PLACED_VERTEX,
        fragmentShader: item.kind === 'layers' ? LAYERS_FRAGMENT : FLIPBOOK_FRAGMENT,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = item.blend === 'add' ? 5 : 4;
    this.write(0);
  }

  use(item: EffectMesh): void {
    if (item === this.item) return;
    this.item = item;
    this.fresh = true;
  }

  update(seconds: number, follow?: Follow): void {
    if (this.fresh || follow || this.item.loops) this.write(seconds, follow);
    this.fresh = false;
  }

  private write(seconds: number, follow?: Follow): void {
    const item = nowOf(this.item, seconds);
    const { uniforms } = this;
    if (follow) this.moved.copy(carried(item, follow));
    // 只照亮船体的由 mist.ts 画
    this.mesh.visible = item.shown !== false && !(item.kind === 'haze' && item.onHull);
    if (item.kind === 'surface') {
      // 形状已经摆到一开始的位置，只差后来动的那一段
      this.mesh.matrix.fromArray(item.matrix).multiply(this.back).premultiply(this.moved);
      return;
    }
    (uniforms.uPlace!.value as Matrix4).fromArray(item.matrix).premultiply(this.moved);
    if (item.kind === 'haze') {
      (uniforms.uColor!.value as Vector3).fromArray(item.color);
      uniforms.uFalloff!.value = item.falloff;
      (uniforms.uSource!.value as Vector2).fromArray(item.source);
      return;
    }
    if (item.kind === 'flat' || item.kind === 'shell') {
      (uniforms.uColor!.value as Vector3).fromArray(item.color);
      uniforms.uCover!.value = item.cover;
      if (item.kind === 'flat') {
        (uniforms.uMove!.value as Vector4).fromArray(item.transform);
        (uniforms.uOuter!.value as Vector3).fromArray(item.outer ?? [0, 0, 0]);
      } else {
        (uniforms.uFresnel!.value as Vector3).fromArray(item.fresnel);
        item.layers.forEach((v, i) => (uniforms.uLayers!.value as Vector4[])[i]!.fromArray(v));
      }
      return;
    }
    const [power, strength] = item.fresnel;
    const floor = item.kind === 'layers' ? (item.floor ?? 0) : 0;
    (uniforms.uFresnel!.value as Vector3).set(power, strength, floor);
    if (item.kind === 'layers') {
      (uniforms.uColor!.value as Vector3).fromArray(item.color);
      item.transforms.forEach((v, i) => (uniforms.uTransform!.value as Vector4[])[i]!.fromArray(v));
      item.scrolls.forEach((v, i) => (uniforms.uScroll!.value as Vector4[])[i]!.fromArray(v));
    } else {
      uniforms.uAt!.value = item.at;
    }
  }
}

// ---- 星门的光束 ----

/** 光丝的宽、长和亮度比配方里的数字大多少，对照游戏截图定的 */
const BEAM_WIDTH = 0.7;
const BEAM_LENGTH = 1.6;
const BEAM_LEVEL = 80;
/** 出来以后多久最亮，占寿命的比例 */
const BEAM_RISE = 0.1;

/** 固定的随机数，0 到 1 */
const chance = (index: number, round: number, which: number): number => {
  const x = Math.sin(index * 127.1 + round * 311.7 + which * 74.7) * 43758.5453;
  return x - Math.floor(x);
};
const within = ([low, high]: [number, number], share: number) => low + (high - low) * share;

/** 最多同时有几条 */
export const beamCount = ({ rate, life }: EffectBeam): number => Math.ceil(rate * life[1]);

/**
 * 第几条光丝这一刻的样子，位置在光束自己的坐标里；还没出来或已经消失的是 undefined。
 * 受力和阻力都不变，走了多远可以直接算。
 */
export function beamSpark(beam: EffectBeam, index: number, seconds: number) {
  const { rate, life, size, start, radius, force, drag, stretch } = beam;
  const span = beamCount(beam) / rate;
  const clock = seconds + index / rate;
  const round = Math.floor(clock / span);
  const age = clock - round * span;
  const pick = (which: number) => chance(index, round, which);
  const share = age / within(life, pick(0));
  if (share >= 1) return undefined;
  const away = radius * Math.sqrt(pick(1));
  const around = pick(2) * 2 * Math.PI;
  const most = force / drag;
  const speed = most * (1 - Math.exp(-drag * age));
  return {
    at: [
      away * Math.cos(around),
      away * Math.sin(around),
      start + most * age - speed / drag,
    ] as Vec3,
    width: BEAM_WIDTH * within(size, pick(3)),
    length: BEAM_LENGTH * speed * stretch,
    level: share < BEAM_RISE ? share / BEAM_RISE : (1 - share) / (1 - BEAM_RISE),
    age,
    shift: [pick(4), pick(5)] as [number, number],
  };
}

const BEAM_VERTEX = /* glsl */ `
uniform vec3 uAxis;
/** 中心的位置；宽、长、明暗、年龄；贴图偏移 */
attribute vec3 at;
attribute vec4 shape;
attribute vec2 shift;
varying vec2 vUv, vShift;
varying float vLevel, vAge;
void main() {
  vUv = position.xy + 0.5;
  vShift = shift;
  vLevel = shape.z;
  vAge = shape.w;
  // 长边顺着光束，绕它转到朝向镜头
  vec3 side = normalize(cross(uAxis, cameraPosition - at) + vec3(1e-6));
  vec3 world = at + side * position.x * shape.x + uAxis * position.y * shape.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;
const BEAM_FRAGMENT = /* glsl */ `
uniform sampler2D tLayers[3];
uniform vec2 uScale[2], uSpeed[2];
uniform vec3 uColor;
varying vec2 vUv, vShift;
varying float vLevel, vAge;
vec3 layer(sampler2D map, vec2 scale, vec2 speed) {
  return pow(texture2D(map, vUv * scale + vShift + speed * vAge).rgb, vec3(2.2));
}
void main() {
  vec4 ink = texture2D(tLayers[2], vUv);
  float mask = min(pow(max(ink.r, max(ink.g, ink.b)), 2.2), ink.a);
  vec3 color = layer(tLayers[0], uScale[0], uSpeed[0]) * layer(tLayers[1], uScale[1], uSpeed[1]);
  gl_FragColor = vec4(color * mask * uColor * vLevel * ${BEAM_LEVEL.toFixed(1)}, 1.0);
  ${OUTPUT}
  ${COVER}
}`;

class Beam {
  readonly mesh: Mesh;
  /** 摆得下几条 */
  private room = 0;
  private attributes!: Record<'at' | 'shape' | 'shift', InstancedBufferAttribute>;
  private readonly uniforms: ShaderMaterial['uniforms'];
  private readonly matrix = new Matrix4();

  constructor(
    private item: EffectBeam,
    texture: TextureLookup,
  ) {
    this.uniforms = {
      uAxis: { value: new Vector3() },
      uColor: { value: new Vector3(...item.color) },
      uScale: { value: item.scales.map((pair) => new Vector2(...pair)) },
      uSpeed: { value: item.speeds.map((pair) => new Vector2(...pair)) },
      tLayers: { value: item.maps.map((path) => texture(path ?? undefined) ?? white) },
    };
    this.mesh = new Mesh(
      this.shapeFor(Math.max(1, beamCount(item))),
      new ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        ...OVER,
        vertexShader: BEAM_VERTEX,
        fragmentShader: BEAM_FRAGMENT,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.update(0);
  }

  private shapeFor(room: number): InstancedBufferGeometry {
    this.room = room;
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(
        Float32Array.of(-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0),
        3,
      ),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const make = (size: number) =>
      new InstancedBufferAttribute(new Float32Array(room * size), size);
    this.attributes = { at: make(3), shape: make(4), shift: make(2) };
    for (const [name, value] of Object.entries(this.attributes)) geometry.setAttribute(name, value);
    return geometry;
  }

  use(item: EffectBeam): void {
    this.item = item;
  }

  update(seconds: number, follow?: Follow): void {
    const item = nowOf(this.item, seconds);
    this.mesh.visible = item.shown !== false;
    const count = beamCount(item);
    if (count > this.room) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = this.shapeFor(count);
    }
    this.matrix.fromArray(item.matrix);
    if (follow) this.matrix.premultiply(carried(item, follow));
    const { elements } = this.matrix;
    (this.uniforms.uAxis!.value as Vector3).setFromMatrixColumn(this.matrix, 2).normalize();
    (this.uniforms.uColor!.value as Vector3).fromArray(item.color);
    const scale =
      [0, 4, 8].reduce(
        (sum, i) => sum + Math.hypot(elements[i]!, elements[i + 1]!, elements[i + 2]!),
        0,
      ) / 3;
    const { at, shape, shift } = this.attributes;
    const place = new Vector3();
    let alive = 0;
    for (let i = 0; i < count; i++) {
      const spark = beamSpark(item, i, seconds);
      if (!spark) continue;
      place.fromArray(spark.at).applyMatrix4(this.matrix);
      const width = spark.width * scale;
      at.setXYZ(alive, place.x, place.y, place.z);
      shape.setXYZW(alive, width, Math.max(width, spark.length), spark.level, spark.age);
      shift.setXY(alive, ...spark.shift);
      alive++;
    }
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = alive;
    for (const attribute of Object.values(this.attributes)) attribute.needsUpdate = true;
  }
}

// ---- 沿路线走的光点 ----

/** 路线贴图和光点，见 traffic.ts */
export interface TrafficSource {
  routes: ReadonlyMap<string, DataTexture>;
  spots: ReadonlyMap<string, Float32Array<ArrayBuffer>>;
}

export const routeTexture = ({ width, height, data }: Routes): DataTexture => {
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
};

/** 路线两头渐隐的那一段占多长：起点是从录像里量的，末端是推断 */
const ROUTE_ENDS = 0.015;

const TRAFFIC_VERTEX = /* glsl */ `
uniform sampler2D tRoutes;
uniform mat4 uPlace;
uniform vec3 uTints[2];
uniform float uSize, uSpeed, uSpread, uLeast, uLens, uTime;
/** 偏移和第几条路线；大小、快慢和方向、颜色、起点 */
attribute vec4 spot, seed;
varying vec3 vTint;
varying vec2 vDot;
void main() {
  int route = int(mod(spot.w + 0.5, float(textureSize(tRoutes, 0).y)));
  float phase = fract(seed.w + seed.y * uSpeed * uTime);
  // 和显卡的线性采样一致：像素中心在半格，首尾相接
  int count = textureSize(tRoutes, 0).x;
  float at = phase * float(count) - 0.5;
  int first = int(floor(at));
  vec3 from = texelFetch(tRoutes, ivec2((first + count) % count, route), 0).xyz;
  vec3 to = texelFetch(tRoutes, ivec2((first + 1) % count, route), 0).xyz;
  vec4 view = viewMatrix * modelMatrix * uPlace * vec4(mix(from, to, fract(at)) + spot.xyz * uSpread, 1.0);
  // 远处不小于视角的这个比例，免得空间站的灯流看不见
  float side = max(seed.x * uSize * length(uPlace[0].xyz), uLeast * uLens * length(view.xyz));
  view.xy += position.xy * 0.5 * side;
  gl_Position = projectionMatrix * view;
  // 两头渐隐，点从末端回到起点时看不到它飞过去
  vTint = mix(uTints[0], uTints[1], seed.z) * clamp(min(phase, 1.0 - phase) / ${ROUTE_ENDS}, 0.0, 1.0);
  vDot = position.xy * 0.5 + 0.5;
}`;
/** 文件里的颜色就是屏幕颜色，不做色调映射，也不做颜色空间换算 */
const TRAFFIC_FRAGMENT = /* glsl */ `
uniform sampler2D tDot;
varying vec3 vTint;
varying vec2 vDot;
void main() {
  vec4 ink = texture2D(tDot, vDot);
  gl_FragColor = vec4(min(vTint * ink.rgb * ink.a, vec3(1.0)), 1.0);
  ${ON_CANVAS}
}`;

class Traffic {
  readonly mesh: Mesh;
  private readonly uniforms: ShaderMaterial['uniforms'];
  private readonly moved = new Matrix4();
  /** 换过、还没写 */
  private fresh = false;

  constructor(
    private item: EffectTraffic,
    routes: DataTexture,
    spots: Float32Array<ArrayBuffer>,
    texture: TextureLookup,
    time: Clock,
  ) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(Float32Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0), 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = spots.length / 8;
    const values = new InstancedInterleavedBuffer(spots, 8);
    geometry.setAttribute('spot', new InterleavedBufferAttribute(values, 4, 0));
    geometry.setAttribute('seed', new InterleavedBufferAttribute(values, 4, 4));
    this.uniforms = {
      tRoutes: { value: routes },
      tDot: { value: texture(item.dot) ?? white },
      uPlace: { value: new Matrix4() },
      uTints: { value: item.tints.map((tint) => new Vector3(...tint)) },
      uSize: { value: item.size },
      uSpeed: { value: item.speed },
      uSpread: { value: item.spread },
      uLeast: { value: item.least },
      /** 镜头退远、视角收窄时乘上收窄的倍数，光点在画面上才一样大 */
      uLens: { value: 1 },
      uTime: time,
    };
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        ...SCREEN,
        vertexShader: TRAFFIC_VERTEX,
        fragmentShader: TRAFFIC_FRAGMENT,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.write(0);
  }

  use(item: EffectTraffic): void {
    if (item === this.item) return;
    this.item = item;
    this.fresh = true;
  }

  update(seconds: number, follow?: Follow): void {
    if (this.fresh || follow || this.item.loops) this.write(seconds, follow);
    this.fresh = false;
  }

  private write(seconds: number, follow?: Follow): void {
    const item = nowOf(this.item, seconds);
    const { uniforms } = this;
    if (follow) this.moved.copy(carried(item, follow));
    this.mesh.visible = item.shown !== false;
    (uniforms.uPlace!.value as Matrix4).fromArray(item.matrix).premultiply(this.moved);
    item.tints.forEach((tint, i) => (uniforms.uTints!.value as Vector3[])[i]!.fromArray(tint));
    uniforms.uSize!.value = item.size;
    uniforms.uSpread!.value = item.spread;
    uniforms.uLeast!.value = item.least;
  }
}

/** 船体材质按船体坐标算光，面片要先摆到位 */
function placed(shape: BufferGeometry, matrix: Matrix4): BufferGeometry {
  const geometry = shape.clone().applyMatrix4(matrix);
  const turn = new Matrix3().setFromMatrix4(matrix);
  const tangents = geometry.getAttribute('tangentDir');
  const one = new Vector3();
  for (let i = 0; i < tangents.count; i++) {
    one.fromBufferAttribute(tangents, i).applyMatrix3(turn).normalize();
    tangents.setXYZ(i, one.x, one.y, one.z);
  }
  return geometry;
}

/** 一件模型的光斑、面片、光束和光点。清单逐项对应：第 n 项永远是同一个东西，藏着的也建好 */
export class EffectGroup {
  readonly group = new Group();
  /** 光斑 */
  readonly glints = new Group();
  /** 光束和沿路线走的光点 */
  readonly streams = new Group();
  /** 有没有会动的 */
  readonly animated: boolean;
  private readonly panels: Panel[];
  private readonly beams: Beam[];
  /** 读不懂的空着 */
  private readonly lanes: (Traffic | undefined)[];
  private readonly flares?: Flares;

  constructor(
    state: EffectState,
    shapes: ReadonlyMap<string, ArrayBuffer>,
    traffic: TrafficSource,
    texture: TextureLookup,
    time: Clock,
    lamps: LampUniforms,
    /** 光斑两边都比这大的画在船体后面；项里写了 `behind` 的以它为准 */
    wide = Infinity,
  ) {
    const made = new Map<string, BufferGeometry>();
    const shapeOf = (item: EffectMesh): BufferGeometry => {
      const key = `${item.kind === 'haze'}${meshKey(item)}:${item.area}:${item.count}`;
      let shape = made.get(key);
      if (!shape) {
        const body = shapes.get(meshKey(item));
        if (body) shape = readMesh(body, item.area, item.count);
        else shape = item.kind === 'haze' ? new BoxGeometry(1, 1, 1) : new PlaneGeometry(1, 1);
        made.set(key, shape);
      }
      return shape;
    };
    this.panels = state.meshes.map((item) => new Panel(item, shapeOf(item), texture, time, lamps));
    this.beams = state.beams.map((item) => new Beam(item, texture));
    this.lanes = state.traffic.map((item) => {
      const routes = traffic.routes.get(item.routes);
      const spots = traffic.spots.get(spotsKey(item));
      // 读不懂的在下载时已经报过
      return routes && spots && new Traffic(item, routes, spots, texture, time);
    });
    if (state.flares.length > 0) this.flares = new Flares(state.flares, wide);
    this.group.add(this.glints, this.streams);
    for (const { mesh } of this.panels) this.group.add(mesh);
    for (const part of [...this.beams, ...this.lanes]) if (part) this.streams.add(part.mesh);
    if (this.flares) this.glints.add(this.flares.mesh);
    this.animated =
      [...state.lights, ...state.flares, ...state.meshes].some((item) => item.loops) ||
      state.emitters.length > 0 ||
      state.beams.length > 0 ||
      state.traffic.length > 0 ||
      state.lights.some((light) => light.noise) ||
      state.meshes.some(
        (item) =>
          item.kind === 'shell' ||
          (item.kind === 'layers' && item.scrolls.some(([x, y]) => x !== 0 || y !== 0)),
      );
  }

  private *parts() {
    yield* this.panels;
    yield* this.beams;
    for (const lane of this.lanes) if (lane) yield lane;
    if (this.flares) yield this.flares;
  }

  /** 换成这一刻的清单，`update` 时才写 */
  use(state: EffectState): void {
    this.panels.forEach((panel, i) => panel.use(state.meshes[i]!));
    this.beams.forEach((beam, i) => beam.use(state.beams[i]!));
    this.lanes.forEach((lane, i) => lane?.use(state.traffic[i]!));
    this.flares?.use(state.flares);
  }

  update(seconds: number, follow?: Follow): void {
    for (const part of this.parts()) part.update(seconds, follow);
  }
}
