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
  Matrix3,
  Matrix4,
  Mesh,
  NearestFilter,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  SrcAlphaFactor,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor,
} from 'three';
import { hullMaterial, type TextureLookup } from './materials';
import {
  type EffectFlare,
  type EffectLight,
  type EffectMesh,
  type EffectPart,
  type EffectState,
  type HullEngines,
  type Loops,
  meshKey,
  type ModelEffects,
  type Vec3,
} from './modelApi';

/** 小灯照在船体上的亮度，对照游戏截图定的 */
const LAMP_LEVEL = 0.6;
const FLARE_LEVEL = 0.07;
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

/** 这一刻的样子：会变化的量换成采样值 */
export const nowOf = <T extends { loops?: Loops }>(item: T, seconds: number): T => {
  if (!item.loops) return item;
  const changed = Object.entries(item.loops).map(([field, { period, values }]) => [
    field,
    values[Math.floor(((seconds / period) % 1) * values.length)],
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

/** 照亮船体的小灯，存成一张数据贴图给船体材质用；停着和全速两套换着用 */
export class Lamps {
  readonly uniforms: LampUniforms;
  private own?: EffectLight[];
  private lights: EffectLight[] = [];
  /** 每盏灯现在的位置和方向 */
  private places: Vector3[] = [];
  private readonly data: Float32Array;
  private readonly texture: DataTexture;

  private readonly engines: EffectLight[];
  private gain = 0;
  private warped = 0;

  constructor(effects: ModelEffects, engines?: HullEngines) {
    this.engines = engines ? engineLights(engines) : [];
    const { profiles, ...states } = effects;
    const most = Math.max(
      1,
      ...Object.values(states).map((state) => state.lights.length + this.engines.length),
    );
    this.texture = dataTexture(TEXELS, most);
    this.data = this.texture.image.data as unknown as Float32Array;
    const width = profiles[0]?.length ?? 1;
    const curves = dataTexture(width, Math.max(1, profiles.length));
    profiles
      .flat()
      .forEach((level, i) => ((curves.image.data as unknown as Float32Array)[i * 4] = level));
    this.uniforms = {
      tLamps: { value: this.texture },
      tLampProfiles: { value: curves },
      uLamps: { value: 0 },
    };
  }

  /** 喷口的灯跟着火焰走 */
  thrust(gain: number, warped: number): void {
    this.gain = gain;
    this.warped = warped;
  }

  use(own: EffectLight[]): void {
    if (own === this.own) return;
    this.own = own;
    const lights = [...own, ...this.engines];
    this.lights = lights;
    this.places = lights.flatMap((light) => [
      new Vector3(...light.position),
      new Vector3(...light.direction),
    ]);
    this.uniforms.uLamps.value = lights.length;
    lights.forEach((_, i) => this.write(i, 0));
    this.texture.needsUpdate = true;
  }

  /** `follow`：船体在动，跟着骨骼走 */
  update(seconds: number, follow?: Follow): void {
    let changed = false;
    this.lights.forEach((light, i) => {
      if (!follow && !light.loops && !light.noise) return;
      this.write(i, seconds, follow);
      changed = true;
    });
    if (changed) this.texture.needsUpdate = true;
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

  private write(index: number, seconds: number, follow?: Follow): void {
    const light = this.fired(nowOf(this.lights[index]!, seconds));
    const cone = light.cone?.map((degrees) => Math.cos((degrees * Math.PI) / 180));
    const noise = light.noise
      ? flicker(seconds * light.noise[1] + index * 7.3) * light.noise[0]
      : 1;
    // 和客户端一样，亮度还要乘半径
    const level = light.shown === false ? 0 : LAMP_LEVEL * light.radius * noise;
    if (follow) {
      const moved = carried(light, follow);
      this.places[index * 2]!.fromArray(light.position).applyMatrix4(moved);
      this.places[index * 2 + 1]!.fromArray(light.direction).transformDirection(moved);
    }
    this.data.set(
      [
        ...this.places[index * 2]!.toArray(),
        light.radius,
        ...light.color.map((value) => value * level),
        light.innerRadius,
        ...this.places[index * 2 + 1]!.toArray(),
        cone?.[0] ?? 0,
        cone?.[1] ?? 0,
        light.profile ?? -1,
        0,
        0,
      ],
      index * TEXELS * 4,
    );
  }
}

/** 叠加发光：只加亮度，不动画布的透明度 */
const ADD = {
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneFactor,
  blendSrcAlpha: ZeroFactor,
  blendDstAlpha: OneFactor,
} as const;
/** 按透明度盖住后面的 */
const OVER = {
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: SrcAlphaFactor,
  blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
} as const;

export const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

// ---- 光斑：总对着镜头的方片，中间最亮 ----

class Flares {
  readonly mesh: Mesh;
  private readonly attributes: Record<'at' | 'size' | 'tint' | 'facing', InstancedBufferAttribute>;

  /** 每个光斑现在的位置和朝向 */
  private readonly places: Vector3[];

  constructor(private readonly flares: EffectFlare[]) {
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
    this.attributes = { at: make(3), size: make(2), tint: make(3), facing: make(4) };
    for (const [name, value] of Object.entries(this.attributes)) geometry.setAttribute(name, value);
    flares.forEach((_, i) => this.write(i, 0));
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        ...ADD,
        vertexShader: /* glsl */ `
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
  vec4 view = viewMatrix * vec4(world, 1.0);
  // 灯在船体表面上，往镜头方向挪一点，免得被表面切掉一半
  view.xyz *= 1.0 - min(0.2, 0.25 * min(extent.x, extent.y) / length(view.xyz));
  view.xy += position.xy * extent;
  gl_Position = projectionMatrix * view;
}`,
        fragmentShader: /* glsl */ `
varying vec2 vCorner;
varying vec3 vTint;
void main() {
  float r = dot(vCorner, vCorner);
  if (r >= 1.0) discard;
  // 中间一小点很亮，外面一圈淡淡的光晕
  float level = (1.0 / (r + 0.012) - 1.0 / 1.012) * (1.0 - r);
  gl_FragColor = vec4(vTint * level * ${FLARE_LEVEL.toFixed(2)}, 1.0);
  ${OUTPUT}
}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  update(seconds: number, follow?: Follow): void {
    let changed = false;
    this.flares.forEach((flare, i) => {
      if (!follow && !flare.loops) return;
      this.write(i, seconds, follow);
      changed = true;
    });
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
    const { at, size, tint, facing } = this.attributes;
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
  return abs(uFresnel.y) * pow(max(1e-4, uFresnel.y < 0.0 ? facing : 1.0 - facing), uFresnel.x);
}`;

/** 两层贴图相乘，再乘遮罩、颜色和边缘的明暗 */
const LAYERS_FRAGMENT = /* glsl */ `
uniform sampler2D tLayers[3];
uniform vec4 uTransform[3], uScroll[3];
uniform vec3 uColor;
uniform vec2 uFresnel;
uniform float uTime;
uniform bool uOver, uSrgb;
varying vec2 vUv;
varying vec3 vNormalDir, vToEye;
${EDGE}
vec2 layerAt(int n) {
  return vUv * uTransform[n].zw + uTransform[n].xy + fract(uScroll[n].xy * uTime) + uScroll[n].zw;
}
/** 特效模型的贴图，数值直接当亮度用；船体配方里的面片要按 sRGB 换算。都是对照游戏画面确定的 */
vec3 layer(int n, sampler2D map) {
  vec3 ink = texture2D(map, layerAt(n)).rgb;
  return uSrgb ? pow(ink, vec3(2.2)) : ink;
}
void main() {
  float edge = edgeLevel();
  vec3 color = layer(0, tLayers[0]) * layer(1, tLayers[1]);
  vec3 mask = layer(2, tLayers[2]);
  if (uOver) {
    gl_FragColor = vec4(color * uColor, clamp(max(mask.r, max(mask.g, mask.b)) * edge, 0.0, 1.0));
  } else {
    gl_FragColor = vec4(color * mask * uColor * edge, 1.0);
  }
  ${OUTPUT}
}`;

/** 序列帧：灰度图按颜色条上色 */
const FLIPBOOK_FRAGMENT = /* glsl */ `
uniform sampler2D tFrames, tRamp;
uniform vec2 uGrid;
uniform float uAt;
uniform vec2 uFresnel;
varying vec2 vUv;
varying vec3 vNormalDir, vToEye;
${EDGE}
void main() {
  float total = uGrid.x * uGrid.y;
  float n = min(fract(uAt), 0.9999) * total;
  vec2 cell = vec2(mod(floor(n), uGrid.x), floor(n / uGrid.x));
  vec4 ink = texture2D(tFrames, (fract(vUv) + cell) / uGrid);
  float level = max(ink.r, max(ink.g, ink.b));
  gl_FragColor = vec4(texture2D(tRamp, vec2(level, 0.5)).rgb * level * edgeLevel(), 1.0);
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

const white = (() => {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
})();

const four = (values: number[] | undefined) => new Vector4(...(values ?? [0, 0, 0, 0]));

class Panel {
  readonly mesh: Mesh;
  private readonly uniforms: ShaderMaterial['uniforms'] = {};
  private readonly moved = new Matrix4();

  constructor(
    private readonly item: EffectMesh,
    shape: BufferGeometry,
    texture: TextureLookup,
    time: Clock,
    lamps: LampUniforms,
  ) {
    if (item.kind === 'surface') {
      this.mesh = new Mesh(
        placed(shape, item.matrix),
        hullMaterial(
          {
            index: 0,
            count: 1,
            type: 'Glass',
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
    this.uniforms = {
      uPlace: { value: new Matrix4() },
      uTurn: { value: item.billboard ?? false },
      uFresnel: { value: new Vector2() },
      ...(item.kind === 'layers'
        ? {
            tLayers: { value: item.maps.map(map) },
            uTransform: { value: item.transforms.map(four) },
            uScroll: { value: item.scrolls.map(four) },
            uColor: { value: new Vector3() },
            uOver: { value: item.blend !== 'add' },
            uSrgb: { value: item.srgb ?? false },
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
        ...(item.kind === 'layers' && item.blend !== 'add' ? OVER : ADD),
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

  update(seconds: number, follow?: Follow): void {
    if (follow || this.item.loops) this.write(seconds, follow);
  }

  private write(seconds: number, follow?: Follow): void {
    const item = nowOf(this.item, seconds);
    const { uniforms } = this;
    if (follow) this.moved.copy(carried(item, follow));
    this.mesh.visible = item.shown !== false;
    if (item.kind === 'surface') {
      // 形状已经摆到没变形时的位置，只差骨骼的移动
      this.mesh.matrixAutoUpdate = false;
      this.mesh.matrix.copy(this.moved);
      return;
    }
    (uniforms.uPlace!.value as Matrix4).fromArray(item.matrix).premultiply(this.moved);
    if (item.kind === 'haze') return;
    (uniforms.uFresnel!.value as Vector2).fromArray(item.fresnel);
    if (item.kind === 'layers') {
      (uniforms.uColor!.value as Vector3).fromArray(item.color);
      item.transforms.forEach((v, i) => (uniforms.uTransform!.value as Vector4[])[i]!.fromArray(v));
      item.scrolls.forEach((v, i) => (uniforms.uScroll!.value as Vector4[])[i]!.fromArray(v));
    } else {
      uniforms.uAt!.value = item.at;
    }
  }
}

/** 船体材质按船体坐标算光，面片要先摆到位 */
function placed(shape: BufferGeometry, at: number[]): BufferGeometry {
  const matrix = new Matrix4().fromArray(at);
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

/** 一种状态（停着、全速或跃迁的一段）的光斑和面片 */
export class EffectGroup {
  readonly group = new Group();
  /** 有没有会动的 */
  readonly animated: boolean;
  private readonly parts: { update(seconds: number, follow?: Follow): void }[] = [];

  constructor(
    state: EffectState,
    shapes: ReadonlyMap<string, ArrayBuffer>,
    texture: TextureLookup,
    time: Clock,
    lamps: LampUniforms,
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
    for (const item of state.meshes) {
      const panel = new Panel(item, shapeOf(item), texture, time, lamps);
      this.parts.push(panel);
      this.group.add(panel.mesh);
    }
    if (state.flares.length > 0) {
      const flares = new Flares(state.flares);
      this.parts.push(flares);
      this.group.add(flares.mesh);
    }
    this.animated =
      [...state.lights, ...state.flares, ...state.meshes].some((item) => item.loops) ||
      state.emitters.length > 0 ||
      state.lights.some((light) => light.noise) ||
      state.meshes.some(
        (item) => item.kind === 'layers' && item.scrolls.some(([x, y]) => x !== 0 || y !== 0),
      );
  }

  update(seconds: number, follow?: Follow): void {
    for (const part of this.parts) part.update(seconds, follow);
  }
}
