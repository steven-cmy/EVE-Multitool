/**
 * 引擎尾焰和尾迹。喷口的位置、大小、形状和颜色来自客户端配方；着色器没有公开，画法是近似的。
 * 每个喷口三部分：长方体里逐步取样的火焰、喷口的光晕、往后拖的尾迹。全部叠加发光，不写深度。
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
const IDLE_LENGTH = 0.18;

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
uniform float uTime, uShapes, uLevel;
uniform vec3 uInner, uOuter;
varying vec3 vAt;
varying vec3 vEye;
varying vec2 vNozzle;
const int STEPS = 16;
void main() {
  vec3 ray = normalize(vAt - vEye);
  // 从进入的面走到离开长方体的那一面
  vec3 far = (mix(vec3(-1.0, -1.0, -1.0), vec3(1.0, 1.0, 0.0), step(0.0, ray)) - vAt) / ray;
  float span = min(far.x, min(far.y, far.z));
  float stride = span / float(STEPS);
  float seed = vNozzle.y * 40.0;
  float pulse = 1.0 + 0.06 * sin(uTime * 21.0 + seed) + 0.05 * sin(uTime * 34.0 + seed * 1.7);
  vec3 light = vec3(0.0);
  float jitter = rand(gl_FragCoord.xy);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = vAt + ray * stride * (float(i) + jitter);
    float back = clamp(-p.z, 0.0, 1.0);
    float width = mix(0.8, 0.22, pow(back, 0.6)) * pulse;
    vec2 at = p.xy / width;
    float inside = step(max(abs(at.x), abs(at.y)), 1.0);
    // 喷口附近看得出形状，往后化开
    float ring = textureLod(tShapes, vec2(at.x * 0.5 + 0.5, (at.y * 0.46 + 0.5 + vNozzle.x) / uShapes), 0.0).r;
    float core = exp(-5.0 * dot(at, at));
    float fade = pow(1.0 - back, 2.2) * pulse;
    light += (uInner * core * 2.6 + uOuter * ring * (1.0 - back) * 0.9) * fade * stride * inside;
  }
  gl_FragColor = vec4(light * 1.8 * uLevel, 1.0);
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

function glows(engines: HullEngines, time: { value: number }): Mesh {
  const quads = new Quads();
  engines.nozzles.forEach(({ transform }, i) => {
    const { at, back, radius } = placeOf(transform);
    // 和引擎一样，光晕在喷口后面一点；小喷口按比例靠近
    const near = at.clone().addScaledVector(back, 2.5 * Math.min(1, radius / 3));
    const seed = [(i * 0.618) % 1];
    const { glow, halo } = engines;
    quads.add({
      position: near.toArray(),
      size: [radius * glow.size * 0.5, radius * glow.size * 0.5],
      tint: hue(glow.color).multiplyScalar(0.34).toArray(),
      seed,
    });
    quads.add({
      position: near.toArray(),
      size: [radius * halo.width * 0.5, radius * halo.height * 0.5],
      tint: hue(halo.color).multiplyScalar(0.1).toArray(),
      seed,
    });
  });
  return quads.mesh(
    glowing(
      { uTime: time },
      /* glsl */ `
uniform float uTime;
attribute vec2 corner, size;
attribute vec3 tint;
attribute float seed;
varying vec2 vCorner;
varying vec3 vTint;
void main() {
  vCorner = corner;
  vTint = tint * (1.0 + 0.12 * sin(uTime * 27.0 + seed * 40.0));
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
      { uTime: time, uTint: { value: hue(engines.trail).multiplyScalar(0.14) } },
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
  const flames = plumes(engines, shapes, time, IDLE_LENGTH, 0.3);
  flames.renderOrder = 5;
  return flames;
}

export function engineGroup(
  engines: HullEngines,
  shapes: Texture,
  hullRadius: number,
  time: { value: number },
): Group {
  const group = new Group();
  const parts = [
    trails(engines, hullRadius * TRAIL_LENGTH, time),
    plumes(engines, shapes, time),
    glows(engines, time),
  ];
  for (const part of parts) {
    if (!part) continue;
    part.renderOrder = 5;
    group.add(part);
  }
  return group;
}
