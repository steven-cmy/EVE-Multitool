/**
 * 引擎尾焰和尾迹。喷口的位置、大小、形状和颜色来自客户端配方；着色器没有公开，画法是近似的。
 * 每个喷口三部分：把喷口图案往后拉长、逐步取样的火焰、喷口的光晕、往后拖的尾迹。全部叠加发光，不写深度。
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  FrontSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  OneFactor,
  ShaderMaterial,
  type Side,
  type Texture,
  Vector3,
  Vector4,
  ZeroFactor,
} from 'three';
import type { HullEngines, Vec3 } from './modelApi';

/** 尾迹长度是船体半径的几倍 */
const TRAIL_LENGTH = 4;

/** 配方里的颜色是高亮度值，只取色相，亮度在这里定 */
const hue = (color: Vec3): Vector3 => {
  const top = Math.max(...color, 1e-6);
  return new Vector3(...color).divideScalar(top);
};

/** 配方里的颜色直接当光来算会偏淡，按给的次数加深；次数是对着游戏截图定的 */
const light = (color: Vec3, power: number): Vector3 => {
  const shown = hue(color);
  return new Vector3(shown.x ** power, shown.y ** power, shown.z ** power);
};

const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

const glowing = (
  uniforms: ShaderMaterial['uniforms'],
  vertex: string,
  fragment: string,
  side: Side = FrontSide,
) =>
  new ShaderMaterial({
    side,
    uniforms,
    transparent: true,
    depthWrite: false,
    // 只加亮度，不动画布的透明度：关掉星云背景后，火焰直接叠在页面底色上
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    vertexShader: vertex,
    fragmentShader: fragment,
  });

export interface EngineTextures {
  shapes: Texture;
  gradients: [Texture, Texture];
  noise: Texture;
}

/** 每帧在变的量：时刻、进入跃迁的程度、火焰强度、航速 */
export interface EngineState {
  time: { value: number };
  warped: { value: number };
  gain: { value: number };
  speed: { value: number };
}

/** 喷口坐标：x、y 从 -1 到 1，z 从 0（喷口）到 -1（末端） */
function plumes(engines: HullEngines, textures: EngineTextures, state: EngineState): InstancedMesh {
  const box = new BoxGeometry(2, 2, 1).translate(0, 0, -0.5);
  const { nozzles } = engines;
  const values = nozzles.flatMap((nozzle, i) => [...nozzle.shapes, (i * 0.618) % 1]);
  box.setAttribute('nozzle', new InstancedBufferAttribute(Float32Array.from(values), 3));
  // 平时的两层，接着是跃迁的两层
  const layers = [...engines.plume, ...engines.warp.plume];
  const four = (key: 'frequency' | 'start' | 'end') => ({
    value: layers.map((layer) => new Vector4(...layer[key])),
  });
  const material = glowing(
    {
      uTime: state.time,
      uWarped: state.warped,
      uGain: state.gain,
      tShapes: { value: textures.shapes },
      tGradients: { value: textures.gradients },
      tNoise: { value: textures.noise },
      uShapes: { value: engines.shapeCount },
      uColor: { value: layers.map((layer) => light(layer.color, 1.25)) },
      uSpeed: { value: layers.map((layer) => layer.speed) },
      uFrequency: four('frequency'),
      uStart: four('start'),
      uEnd: four('end'),
    },
    /* glsl */ `
attribute vec3 nozzle;
varying vec3 vAt;
varying vec3 vEye;
varying vec3 vNozzle;
void main() {
  vAt = position;
  vEye = (inverse(modelMatrix * instanceMatrix) * vec4(cameraPosition, 1.0)).xyz;
  vNozzle = nozzle;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,
    /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler2D tShapes;
uniform sampler2D tGradients[2];
uniform sampler3D tNoise;
uniform float uTime, uShapes, uWarped, uGain;
uniform vec3 uColor[4];
uniform float uSpeed[4];
uniform vec4 uFrequency[4], uStart[4], uEnd[4];
varying vec3 vAt;
varying vec3 vEye;
varying vec3 vNozzle;
const int STEPS = 28;
/**
 * 渐变图横向是沿喷流的距离，八行分两组：上面四行平时用，下面四行跃迁用，组内按喷口图案从暗到亮。
 * 跃迁的第一张图在三成和六成处各亮一次，后一次柔和；第二张图在三成处另有一道很窄的白线，就是游戏里那圈实的亮边。
 * 平时第二张图在两成处有一段淡红的细线。这些颜色是图里自带的，不再染成火焰的颜色。
 */
vec4 ramp(sampler2D gradient, int layer, float along, float body) {
  float bright = smoothstep(0.0, 0.6, body);
  // 最暗的一行有杂色，不用
  // 第二张图平时最亮的一行，喷口处的白线太靠前，截图里没有
  float row = layer == 0 ? 1.7 + 1.8 * bright : 2.5;
  float warpRow = 2.3 + 1.2 * bright;
  return mix(
    textureLod(gradient, vec2(along, row / 8.0), 0.0),
    textureLod(gradient, vec2(along, (warpRow + 4.0) / 8.0), 0.0),
    uWarped);
}
/**
 * 一层火焰在一点上的亮度。喷口形状往后拉长，用噪声把取样的位置推歪。
 * 噪声沿长度方向的频率很低，所以看起来是顺着喷流的细纹。
 */
vec3 flame(sampler2D gradient, int layer, float shape, vec3 p) {
  int warp = layer + 2;
  vec4 frequency = mix(uFrequency[layer], uFrequency[warp], uWarped);
  float speed = mix(uSpeed[layer], uSpeed[warp], uWarped);
  float back = -p.z / uGain;
  vec4 reach = mix(mix(uStart[layer], uEnd[layer], back), mix(uStart[warp], uEnd[warp], back), uWarped);
  vec3 at = p * frequency.xyz + vec3(0.0, 0.0, uTime * speed * frequency.w) + vNozzle.z;
  vec3 noise = textureLod(tNoise, at, 0.0).rgb * 2.0 - 1.0;
  // 平时的火焰往后收窄成锥形，跃迁时只收一点
  float width = 1.0 - mix(0.6, 0.25, uWarped) * min(back, 1.0);
  // 平时第二层只是中间的一段芯，跃迁时铺满整个喷口
  if (layer == 1) width *= mix(0.7, 1.0, uWarped);
  vec2 across = (p.xy + noise.xy * reach.xy * (layer == 0 ? 0.5 : 0.25)) / width;
  // 亮带要齐，所以噪声只推动横向的位置，沿长度的明暗不动
  float along = clamp(back, 0.0, 1.0);
  float inside = step(max(abs(across.x), abs(across.y)), 1.0);
  float body = textureLod(tShapes, vec2(across.x * 0.5 + 0.5, (across.y * 0.46 + 0.5 + shape) / uShapes), 0.0).r;
  vec4 fade = ramp(gradient, layer, along, body);
  // 图案边缘的过渡处会带出渐变图的杂色，压掉
  inside *= smoothstep(mix(0.05, 0.0, uWarped), mix(0.3, 0.12, uWarped), body);
  float level = max(0.0, 1.0 + noise.x * (layer == 0 ? 1.2 : 0.5)) * smoothstep(1.0, mix(0.55, 0.65, uWarped), back);
  // 紧贴喷口的一小段叠着光晕，压低一些
  level *= mix(0.45, 1.0, smoothstep(0.0, 0.12, back));
  vec3 tint = mix(uColor[layer], uColor[warp], uWarped);
  // 第二张图的透明通道是一段段的平台，和截图对过，跃迁时看不到，平时只淡淡垫一层
  vec3 ink = layer == 0
    ? tint * fade.rgb * fade.a * mix(0.36, 0.5, uWarped)
    : fade.rgb * fade.a * mix(0.8 * smoothstep(0.08, 0.17, back), 2.2, uWarped) + tint * fade.a * 0.12 * (1.0 - uWarped);
  return ink * inside * level;
}
void main() {
  vec3 ray = normalize(vAt - vEye);
  // 从进入的面走到离开长方体的那一面
  vec3 far = (mix(vec3(-1.0, -1.0, -1.0), vec3(1.0, 1.0, 0.0), step(0.0, ray)) - vAt) / ray;
  float stride = min(far.x, min(far.y, far.z)) / float(STEPS);
  vec3 light = vec3(0.0);
  float jitter = rand(gl_FragCoord.xy);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = vAt + ray * stride * (float(i) + jitter);
    light += flame(tGradients[0], 0, vNozzle.x, p) + flame(tGradients[1], 1, vNozzle.y, p);
  }
  light *= stride * mix(0.75, 0.55, uWarped) * min(1.0, 0.5 + uGain);
  // 亮处发白，暗处留下喷流的颜色
  float top = max(max(light.r, light.g), max(light.b, 1e-5));
  float level = 1.0 - exp(-0.9 * pow(top, 0.7));
  gl_FragColor = vec4(mix(light / top, vec3(1.0), 0.25 * level * level) * level * 0.85, 1.0);
  ${OUTPUT}
}`,
  );
  const mesh = new InstancedMesh(box, material, nozzles.length);
  nozzles.forEach((nozzle, i) => mesh.setMatrixAt(i, new Matrix4().fromArray(nozzle.transform)));
  mesh.frustumCulled = false;
  return mesh;
}

/** 一组四边形，每个四角的位置由顶点着色器摆 */
class Quads {
  private readonly data: Record<string, { size: number; values: number[] }> = {};
  private count = 0;

  add(values: Record<string, number[]>): void {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      for (const [name, value] of Object.entries({ ...values, corner: [x, y] })) {
        this.data[name] ??= { size: value.length, values: [] };
        this.data[name].values.push(...value);
      }
    }
    this.count++;
  }

  mesh(material: ShaderMaterial): Mesh {
    const geometry = new BufferGeometry();
    for (const [name, { size, values }] of Object.entries(this.data)) {
      geometry.setAttribute(name, new BufferAttribute(Float32Array.from(values), size));
    }
    geometry.setIndex(
      Array.from({ length: this.count }, (_, i) =>
        [0, 1, 2, 0, 2, 3].map((corner) => corner + i * 4),
      ).flat(),
    );
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** 喷口的中心、朝后的方向和半径 */
const placeOf = (transform: number[]) => {
  const matrix = new Matrix4().fromArray(transform);
  const x = new Vector3().setFromMatrixColumn(matrix, 0).length();
  const y = new Vector3().setFromMatrixColumn(matrix, 1).length();
  return {
    at: new Vector3().setFromMatrixPosition(matrix),
    back: new Vector3().setFromMatrixColumn(matrix, 2).normalize().negate(),
    radius: Math.max(x, y),
    /** 火焰全长 */
    depth: new Vector3().setFromMatrixColumn(matrix, 2).length(),
  };
};

function glows(engines: HullEngines, state: EngineState): Mesh {
  const quads = new Quads();
  engines.nozzles.forEach(({ transform }, i) => {
    const { at, back, radius } = placeOf(transform);
    // 和引擎一样，光晕在喷口后面一点；小喷口按比例靠近
    const near = at.clone().addScaledVector(back, 2.5 * Math.min(1, radius / 3));
    const seed = [(i * 0.618) % 1];
    const { glow, halo, warp } = engines;
    quads.add({
      position: near.toArray(),
      size: [radius * glow.size * 0.5, radius * glow.size * 0.5],
      tint: hue(glow.color).multiplyScalar(0.04).toArray(),
      warpTint: hue(warp.glow).multiplyScalar(0.04).toArray(),
      seed,
    });
    // 圆的一团和横着拉长的一条，颜色相同
    const far = at.clone().addScaledVector(back, 3 * Math.min(1, radius / 3));
    quads.add({
      position: far.toArray(),
      size: [radius * halo.round * 0.5, radius * halo.round * 0.5],
      tint: hue(halo.color).multiplyScalar(0.02).toArray(),
      warpTint: hue(warp.halo).multiplyScalar(0.02).toArray(),
      seed,
    });
    quads.add({
      position: far.toArray(),
      size: [radius * halo.width * 0.5, radius * halo.height * 0.5],
      tint: hue(halo.color).multiplyScalar(0.035).toArray(),
      warpTint: hue(warp.halo).multiplyScalar(0.035).toArray(),
      seed,
    });
  });
  return quads.mesh(
    glowing(
      { uTime: state.time, uWarped: state.warped, uGain: state.gain },
      /* glsl */ `
uniform float uTime, uWarped, uGain;
attribute vec2 corner, size;
attribute vec3 tint, warpTint;
attribute float seed;
varying vec2 vCorner;
varying vec3 vTint;
void main() {
  vCorner = corner;
  vTint = mix(tint, warpTint, uWarped) * uGain * (1.0 + 0.12 * sin(uTime * 27.0 + seed * 40.0));
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  view.xy += corner * size;
  gl_Position = projectionMatrix * view;
}`,
      /* glsl */ `
varying vec2 vCorner;
varying vec3 vTint;
void main() {
  float level = max(0.0, 1.0 - length(vCorner));
  gl_FragColor = vec4(vTint * (pow(level, 3.0) + 0.6 * pow(level, 10.0)), 1.0);
  ${OUTPUT}
}`,
    ),
  );
}

/**
 * 引擎尾迹（游戏设置里的 engine trail），和火焰是两个独立的效果。
 * 从火焰中段起算，慢慢亮起来，所以两者之间有空隙；跃迁时引擎算出的长度超过上限，不画。
 */
function trails(engines: HullEngines, length: number, state: EngineState): Mesh | undefined {
  const lit = engines.nozzles.filter((nozzle) => nozzle.trail);
  if (lit.length === 0) return undefined;
  const quads = new Quads();
  lit.forEach(({ transform }, i) => {
    const { at, back, radius, depth } = placeOf(transform);
    quads.add({
      position: at.toArray(),
      along: back.multiplyScalar(length).toArray(),
      // 客户端的尾迹模型宽度是 1，按喷口半径放大，也就是喷口的一半宽
      size: [radius * 0.5],
      flame: [depth / length],
      seed: [(i * 0.618) % 1],
    });
  });
  return quads.mesh(
    glowing(
      {
        uTime: state.time,
        uSpeed: state.speed,
        uWarped: state.warped,
        uTint: { value: light(engines.trail, 2.2).multiplyScalar(0.17) },
      },
      /* glsl */ `
attribute vec2 corner;
attribute vec3 along;
attribute float size, seed, flame;
varying vec3 vAt;
varying float vFlame;
void main() {
  vFlame = flame;
  float back = corner.y * 0.5 + 0.5;
  vec4 start = modelViewMatrix * vec4(position, 1.0);
  vec4 view = modelViewMatrix * vec4(position + along * back, 1.0);
  // 沿着尾迹的方向，总把宽的一面对着镜头
  vec3 axis = normalize((modelViewMatrix * vec4(along, 0.0)).xyz);
  vec3 side = cross(axis, normalize(view.xyz));
  view.xyz += normalize(side + vec3(1e-5)) * corner.x * size;
  vAt = vec3(corner.x, back, seed);
  gl_Position = projectionMatrix * view;
}`,
      /* glsl */ `
uniform float uTime, uSpeed, uWarped;
uniform vec3 uTint;
varying vec3 vAt;
varying float vFlame;
void main() {
  float across = smoothstep(1.0, 0.5, abs(vAt.x));
  float back = vAt.y;
  // 和火焰分开：火焰末端之后才慢慢亮起来，到火焰两倍多长的地方最亮
  float fade = smoothstep(vFlame, vFlame * 2.3, back) * (1.0 - back);
  float flow = 0.88 + 0.12 * sin(back * 60.0 - uTime * 9.0 + vAt.z * 40.0);
  gl_FragColor = vec4(uTint * min(uSpeed, 1.0) * (1.0 - uWarped) * across * fade * flow, 1.0);
  ${OUTPUT}
}`,
      DoubleSide,
    ),
  );
}

export function engineGroup(
  engines: HullEngines,
  textures: EngineTextures,
  hullRadius: number,
  state: EngineState,
): Group {
  const group = new Group();
  const parts = [
    trails(engines, hullRadius * TRAIL_LENGTH, state),
    plumes(engines, textures, state),
    glows(engines, state),
  ];
  for (const part of parts) {
    if (!part) continue;
    part.renderOrder = 5;
    group.add(part);
  }
  return group;
}
