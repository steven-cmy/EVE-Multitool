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
  ZeroFactor,
} from 'three';
import type { HullEngines, Vec3 } from './modelApi';

/** 尾迹长度是船体半径的几倍 */
const TRAIL_LENGTH = 4;
/** 停着时的火焰是全速时的几分之几长 */
const IDLE_LENGTH = 0.35;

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

/** 喷口坐标：x、y 从 -1 到 1，z 从 0（喷口）到 -1（末端） */
function plumes(
  engines: HullEngines,
  shapes: Texture,
  time: { value: number },
  warped: { value: number },
  length = 1,
  level = 1,
): InstancedMesh {
  const box = new BoxGeometry(2, 2, 1).translate(0, 0, -0.5);
  const { nozzles } = engines;
  const values = nozzles.flatMap((nozzle, i) => [nozzle.shape, (i * 0.618) % 1]);
  box.setAttribute('nozzle', new InstancedBufferAttribute(Float32Array.from(values), 2));
  const material = glowing(
    {
      uTime: time,
      uLevel: { value: level },
      tShapes: { value: shapes },
      uShapes: { value: engines.shapeCount },
      uInner: { value: hue(engines.plume[1]) },
      uOuter: { value: hue(engines.plume[0]) },
      uWarped: warped,
      uWarpInner: { value: hue(engines.warp.plume[1]) },
      uWarpOuter: { value: hue(engines.warp.plume[0]) },
    },
    /* glsl */ `
attribute vec2 nozzle;
varying vec3 vAt;
varying vec3 vEye;
varying vec2 vNozzle;
void main() {
  vAt = position;
  vEye = (inverse(modelMatrix * instanceMatrix) * vec4(cameraPosition, 1.0)).xyz;
  vNozzle = nozzle;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,
    /* glsl */ `
#include <common>
uniform sampler2D tShapes;
uniform float uTime, uShapes, uLevel, uWarped;
uniform vec3 uInner, uOuter, uWarpInner, uWarpOuter;
varying vec3 vAt;
varying vec3 vEye;
varying vec2 vNozzle;
const int STEPS = 28;
float cell(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 o = vec2(0.0, 1.0);
  return mix(
    mix(mix(cell(i), cell(i + o.yxx), f.x), mix(cell(i + o.xyx), cell(i + o.yyx), f.x), f.y),
    mix(mix(cell(i + o.xxy), cell(i + o.yxy), f.x), mix(cell(i + o.xyy), cell(i + 1.0), f.x), f.y),
    f.z);
}
void main() {
  vec3 ray = normalize(vAt - vEye);
  // 从进入的面走到离开长方体的那一面
  vec3 far = (mix(vec3(-1.0, -1.0, -1.0), vec3(1.0, 1.0, 0.0), step(0.0, ray)) - vAt) / ray;
  float stride = min(far.x, min(far.y, far.z)) / float(STEPS);
  float seed = vNozzle.y * 40.0;
  vec3 inner = mix(uInner, uWarpInner, uWarped);
  vec3 outer = mix(uOuter, uWarpOuter, uWarped);
  vec3 light = vec3(0.0);
  float jitter = rand(gl_FragCoord.xy);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = vAt + ray * stride * (float(i) + jitter);
    float back = clamp(-p.z, 0.0, 1.0);
    // 火焰是喷口图案往后拉长的柱体；每一缕长短不同，看起来是一条条顺着喷流的细纹
    vec3 flow = vec3(p.xy * 5.0 + seed, back * 2.0 - uTime * 6.6);
    float streak = noise(flow) * 0.6 + noise(flow * vec3(2.7, 2.7, 1.3)) * 0.4;
    float reach = back / mix(0.35, 1.25, streak);
    // 越往后晃得越厉害
    vec2 at = p.xy + (vec2(noise(flow.yxz * 0.7), streak) - 0.5) * 0.25 * back;
    float ring = textureLod(tShapes, vec2(at.x * 0.5 + 0.5, (at.y * 0.46 + 0.5 + vNozzle.x) / uShapes), 0.0).r;
    float core = smoothstep(0.85, 0.0, length(at));
    float tail = smoothstep(1.0, 0.6, back);
    light += (outer * ring * exp(-5.0 * reach) + inner * core * 0.18 * exp(-9.0 * reach)) * tail * stride;
  }
  // 亮处发白，暗处留下喷流的颜色
  float top = max(max(light.r, light.g), max(light.b, 1e-5));
  float level = 1.0 - exp(-1.5 * uLevel * top);
  gl_FragColor = vec4(mix(light / top, vec3(1.0), 0.2 + 0.4 * level * level) * level * 0.85, 1.0);
  ${OUTPUT}
}`,
  );
  const mesh = new InstancedMesh(box, material, nozzles.length);
  nozzles.forEach((nozzle, i) =>
    mesh.setMatrixAt(i, new Matrix4().fromArray(nozzle.transform).scale(new Vector3(1, 1, length))),
  );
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

function glows(engines: HullEngines, time: { value: number }, warped: { value: number }): Mesh {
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
      { uTime: time, uWarped: warped },
      /* glsl */ `
uniform float uTime, uWarped;
attribute vec2 corner, size;
attribute vec3 tint, warpTint;
attribute float seed;
varying vec2 vCorner;
varying vec3 vTint;
void main() {
  vCorner = corner;
  vTint = mix(tint, warpTint, uWarped) * (1.0 + 0.12 * sin(uTime * 27.0 + seed * 40.0));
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

function trails(engines: HullEngines, length: number, time: { value: number }): Mesh | undefined {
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
      { uTime: time, uTint: { value: hue(engines.trail).multiplyScalar(0.05) } },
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
uniform float uTime;
uniform vec3 uTint;
varying vec3 vAt;
void main() {
  float across = pow(max(0.0, 1.0 - abs(vAt.x)), 1.6);
  float back = vAt.y;
  float fade = smoothstep(0.0, 0.03, back) * pow(1.0 - back, 2.0);
  float flow = 0.88 + 0.12 * sin(back * 60.0 - uTime * 9.0 + vAt.z * 40.0);
  gl_FragColor = vec4(uTint * across * fade * flow, 1.0);
  ${OUTPUT}
}`,
      DoubleSide,
    ),
  );
}

/** 停着时喷口也有一点短火焰 */
export function idleFlames(
  engines: HullEngines,
  shapes: Texture,
  time: { value: number },
): InstancedMesh {
  const flames = plumes(engines, shapes, time, { value: 0 }, IDLE_LENGTH, 0.7);
  flames.renderOrder = 5;
  return flames;
}

export function engineGroup(
  engines: HullEngines,
  shapes: Texture,
  hullRadius: number,
  time: { value: number },
  warped: { value: number },
): Group {
  const group = new Group();
  const parts = [
    trails(engines, hullRadius * TRAIL_LENGTH, time),
    plumes(engines, shapes, time, warped),
    glows(engines, time, warped),
  ];
  for (const part of parts) {
    if (!part) continue;
    part.renderOrder = 5;
    group.add(part);
  }
  return group;
}
