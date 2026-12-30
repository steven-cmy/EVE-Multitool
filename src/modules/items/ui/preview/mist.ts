/**
 * 只照亮船体的光雾（2026 冬季涂装的青白光）：离中心越近的船面越亮，船体外面的空处不亮。
 * 着色器没有公开；四个数的用途和船体配方里的光雾相同，按离中心的远近取亮度是对着机库截图定的。
 */
import {
  type BufferGeometry,
  Matrix4,
  Mesh,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three';
import { ADD } from './effects';
import type { EffectMesh } from './modelApi';

type Haze = Extract<EffectMesh, { kind: 'haze' }>;

export const clings = (item: EffectMesh): item is Haze =>
  item.kind === 'haze' && item.onHull === true;

/** 船体再画一遍，几团光雾一起加上去 */
export class HullMist {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;

  constructor(
    hazes: readonly Haze[],
    solid: (geometry: BufferGeometry, material: ShaderMaterial) => Mesh,
    hull: BufferGeometry,
  ) {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      ...ADD,
      blendDst: OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      defines: { HAZES: hazes.length, MOST: '0.3', RISE: '1.2', NEARER: '0.5', KEEP: '0.6' },
      uniforms: {
        /** 场景里的位置 → 光雾自己的坐标，边缘离中心 0.5 */
        uInside: { value: hazes.map(() => new Matrix4()) },
        uColor: { value: hazes.map(() => new Vector3()) },
        /** 往中间收多少，中间光源的大小和亮度 */
        uShape: { value: hazes.map(() => new Vector4()) },
      },
      vertexShader: /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vWorld;
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 world = modelMatrix * vec4(transformed, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
      fragmentShader: /* glsl */ `
uniform mat4 uInside[HAZES];
uniform vec3 uColor[HAZES];
uniform vec4 uShape[HAZES];
varying vec3 vWorld;
void main() {
  vec3 light = vec3(0.0);
  for (int i = 0; i < HAZES; i++) {
    vec3 at = (uInside[i] * vec4(vWorld, 1.0)).xyz;
    // 顺着视线的远近只算一半：挡在前面的侧舷和后面的船身几乎一样亮（量自机库截图）
    float along = dot(at, normalize(at - (uInside[i] * vec4(cameraPosition, 1.0)).xyz));
    float r = 2.0 * sqrt(max(0.0, dot(at, at) - (1.0 - NEARER * NEARER) * along * along));
    if (r >= 1.0) continue;
    float core = uShape[i].y > 0.0 ? max(0.0, 1.0 - r / uShape[i].y) : 0.0;
    light += uColor[i] * pow(1.0 - r * r, uShape[i].x) * (1.0 + uShape[i].z * core * core);
  }
  float level = max(light.r, max(light.g, light.b));
  vec3 tint = pow(light / max(level, 1e-4), vec3(1.3, 0.6, 1.0));
#ifndef TONE_MAPPING
  // 做泛光的那一遍要原来的亮度
  gl_FragColor = vec4(tint * level * 0.5, 0.0);
  return;
#endif
  if (level < 0.001) discard;
  // 不走色调映射：那会把亮处洗成白，底下的板缝也看不见。这条曲线只压亮度、留住颜色，最亮到 MOST；
  // 两个数量自机库截图里娜迦的板缝：船头最暗的缝是 (149, 191, 195)，往船尾退得慢
  gl_FragColor = vec4(tint * MOST * (1.0 - exp(-RISE * level / MOST)), 1.0);
  #include <colorspace_fragment>
  // 浅色船体本来就亮，先压暗一点再加，才不会一片白
  gl_FragColor.a = KEEP * gl_FragColor.g;
}`,
    });
    this.mesh = solid(hull, material) as Mesh<BufferGeometry, ShaderMaterial>;
    this.mesh.renderOrder = 1;
    this.use(hazes);
  }

  /** 换成这一刻的 */
  use(hazes: readonly Haze[]): void {
    const { uInside, uColor, uShape } = this.mesh.material.uniforms;
    let lit = false;
    for (const [i, { matrix, color, falloff, source, shown }] of hazes.entries()) {
      (uInside!.value as Matrix4[])[i]!.fromArray(matrix).invert();
      const now = (uColor!.value as Vector3[])[i]!.fromArray(shown === false ? [0, 0, 0] : color);
      (uShape!.value as Vector4[])[i]!.set(falloff, ...source, 0);
      lit ||= now.lengthSq() > 1e-8;
    }
    this.mesh.visible = lit;
  }
}
