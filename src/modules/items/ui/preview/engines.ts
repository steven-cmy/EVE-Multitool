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
      uColor: { value: layers.map((layer) => hue(layer.color)) },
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
varying vec3 vSize;
void main() {
  vAt = position;
  vEye = (inverse(modelMatrix * instanceMatrix) * vec4(cameraPosition, 1.0)).xyz;
  vNozzle = nozzle;
  vSize = vec3(length(instanceMatrix[0]), length(instanceMatrix[1]), length(instanceMatrix[2]));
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
varying vec3 vSize;
const int STEPS = 28;
/**
 * 一层火焰在一点上的亮度。喷口形状往后拉长，用噪声把取样的位置推歪；沿长度的明暗和颜色取渐变图。
 * 噪声沿长度方向的频率很低，所以看起来是顺着喷流的细纹。
 */
vec3 flame(sampler2D gradient, int layer, float shape, vec3 p) {
  int warp = layer + 2;
  vec4 frequency = mix(uFrequency[layer], uFrequency[warp], uWarped);
  float speed = mix(uSpeed[layer], uSpeed[warp], uWarped);
  float back = -p.z / uGain;
  vec4 reach = mix(mix(uStart[layer], uEnd[layer], back), mix(uStart[warp], uEnd[warp], back), uWarped);
  vec3 at = p * vSize * frequency.xyz + vec3(0.0, 0.0, uTime * speed * frequency.w) + vNozzle.z;
  vec3 noise = textureLod(tNoise, at, 0.0).rgb * 2.0 - 1.0;
  vec2 across = p.xy + noise.xy * reach.xy;
  float along = clamp(back + noise.z * reach.z, 0.0, 1.0);
  float inside = step(max(abs(across.x), abs(across.y)), 1.0);
  float body = textureLod(tShapes, vec2(across.x * 0.5 + 0.5, (across.y * 0.46 + 0.5 + shape) / uShapes), 0.0).r;
  vec4 fade = textureLod(gradient, vec2(along, (shape + 0.5) / uShapes), 0.0);
  float level = max(0.0, 1.0 + noise.x * reach.w * 2.0) * smoothstep(1.0, 0.6, back);
  return (mix(uColor[layer], uColor[warp], uWarped) * fade.a * fade.a + fade.rgb * 0.5) * body * inside * level;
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
  light *= stride * 0.7 * min(1.0, 0.5 + uGain);
  // 亮处发白，暗处留下喷流的颜色
  float top = max(max(light.r, light.g), max(light.b, 1e-5));
  float level = 1.0 - exp(-1.5 * top);
  gl_FragColor = vec4(mix(light / top, vec3(1.0), 0.4 * level * level) * level * 0.85, 1.0);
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
      tint: hue(glow.color).multiplyScalar(0.06).toArray(),
      warpTint: hue(warp.glow).multiplyScalar(0.06).toArray(),
      seed,
    });
    quads.add({
      position: near.toArray(),
      size: [radius * halo.width * 0.5, radius * halo.height * 0.5],
      tint: hue(halo.color).multiplyScalar(0.05).toArray(),
      warpTint: hue(warp.halo).multiplyScalar(0.05).toArray(),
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

function trails(engines: HullEngines, length: number, state: EngineState): Mesh | undefined {
  const lit = engines.nozzles.filter((nozzle) => nozzle.trail);
  if (lit.length === 0) return undefined;
  const quads = new Quads();
  lit.forEach(({ transform }, i) => {
    const { at, back, radius } = placeOf(transform);
    quads.add({
      position: at.toArray(),
      along: back.multiplyScalar(length).toArray(),
      size: [radius],
      seed: [(i * 0.618) % 1],
    });
  });
  return quads.mesh(
    glowing(
      {
        uTime: state.time,
        uSpeed: state.speed,
        uTint: { value: hue(engines.trail).multiplyScalar(0.05) },
      },
      /* glsl */ `
attribute vec2 corner;
attribute vec3 along;
attribute float size, seed;
varying vec3 vAt;
void main() {
  float back = corner.y * 0.5 + 0.5;
  vec4 start = modelViewMatrix * vec4(position, 1.0);
  vec4 view = modelViewMatrix * vec4(position + along * back, 1.0);
  // 沿着尾迹的方向，总把宽的一面对着镜头
  vec3 axis = normalize((modelViewMatrix * vec4(along, 0.0)).xyz);
  vec3 side = cross(axis, normalize(view.xyz));
  view.xyz += normalize(side + vec3(1e-5)) * corner.x * size * mix(0.75, 1.5, back);
  vAt = vec3(corner.x, back, seed);
  gl_Position = projectionMatrix * view;
}`,
      /* glsl */ `
uniform float uTime, uSpeed;
uniform vec3 uTint;
varying vec3 vAt;
void main() {
  float across = pow(max(0.0, 1.0 - abs(vAt.x)), 1.6);
  float back = vAt.y;
  float fade = smoothstep(0.0, 0.03, back) * pow(1.0 - back, 2.0);
  float flow = 0.88 + 0.12 * sin(back * 60.0 - uTime * 9.0 + vAt.z * 40.0);
  gl_FragColor = vec4(uTint * min(uSpeed, 1.0) * across * fade * flow, 1.0);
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
