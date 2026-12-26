/** 星系内地图上的低精度模型和天体的材质：基础贴图加一个方向的光，没有反光和特效 */
import {
  type BufferGeometry,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector3,
} from 'three';
import type { Ball } from '../../../../../../scripts/model-preview/balls.mjs';

type Vec3 = readonly [number, number, number];

export interface SimpleArea {
  index: number;
  count: number;
  materials: { diffuse: Vec3; fresnel: Vec3 }[];
  textures: { albedo?: string; material?: string };
}

/** 光从哪边来，所有材质共用 */
export interface SunUniform {
  uSun: { value: Vector3 };
}

const vectors = (list: readonly Vec3[]) => list.map((v) => new Vector3(...v));

const VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vAt, vFacing;
void main() {
  vUv = uv;
  vAt = position;
  vFacing = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const HEAD = /* glsl */ `
uniform vec3 uSun;
varying vec2 vUv;
varying vec3 vAt, vFacing;
/** 背光面留一点，不然看不见形状 */
float lit(float dark) { return dark + (1.0 - dark) * max(0.0, dot(normalize(vFacing), uSun)); }
`;

/** 船体：四种材质的颜色按材质贴图选，再乘基础贴图 */
export function hullColor(
  area: SimpleArea,
  texture: (path: string | undefined) => Texture | undefined,
  sun: SunUniform,
): ShaderMaterial {
  const [albedo, zone] = [texture(area.textures.albedo), texture(area.textures.material)];
  return new ShaderMaterial({
    defines: { ...(albedo && { ALBEDO: '' }), ...(zone && { ZONE: '' }) },
    uniforms: {
      uSun: sun.uSun,
      tAlbedo: { value: albedo ?? null },
      tZone: { value: zone ?? null },
      uDiffuse: { value: vectors(area.materials.map((m) => m.diffuse)) },
      uFresnel: { value: vectors(area.materials.map((m) => m.fresnel)) },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
${HEAD}
uniform sampler2D tAlbedo, tZone;
uniform vec3 uDiffuse[4], uFresnel[4];
void main() {
  float zone = 0.0;
  #ifdef ZONE
  zone = texture2D(tZone, vUv).r * 3.0;
  #endif
  vec3 color = vec3(0.0);
  // 金属的颜色在反光色里，底色几乎是黑的
  for (int i = 0; i < 4; i++) {
    color += (uDiffuse[i] + uFresnel[i]) * max(0.0, 1.0 - abs(zone - float(i)));
  }
  #ifdef ALBEDO
  color *= pow(texture2D(tAlbedo, vUv).rgb, vec3(2.2));
  #endif
  color *= lit(0.18) * 2.6;
  gl_FragColor = vec4(pow(color / (1.0 + color * 0.4), vec3(1.0 / 2.2)), 1.0);
}`,
  });
}

/** 半径 1 的球，贴图坐标和客户端的 planetsphere.gr2 一致 */
export function ballGeometry(): BufferGeometry {
  const sphere = new SphereGeometry(1, 96, 64);
  const uv = sphere.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) - 0.5, 1 - uv.getY(i));
  return sphere;
}

/** 配方里的颜色整体很暗的（风暴行星）提亮，各颜色之间的比例不变 */
const brighten = (tints: readonly Vec3[]): Vec3[] => {
  const gain = Math.min(4, Math.max(1, 0.5 / Math.max(0.01, ...tints.flat())));
  return tints.map(([r, g, b]) => [r * gain, g * gain, b * gain]);
};

const PAINT: Record<Ball['kind'], string> = {
  height: 'color = byHeight();',
  // 岩浆在低处，自己发光
  lava: `
  float crack = 1.0 - smoothstep(-2.1, -1.4, high);
  color = byHeight() * 3.0;
  glow = uTints[0] * crack * 0.85;`,
  bands: `
  vec3 share = pattern(vUv).rgb;
  color = (uTints[0] * share.r + uTints[1] * share.g + uTints[2] * share.b)
    * 0.75;`,
  star: `
  float heat = texture2D(tMap, vUv).a;
  glow = texture2D(tRamp, vec2(clamp(0.35 + heat * 0.8, 0.02, 0.98), 0.5)).rgb;
  // 有几条颜色条整条都很暗
  vec3 usual = texture2D(tRamp, vec2(0.6, 0.5)).rgb;
  glow *= clamp(0.68 / max(0.05, max(usual.r, max(usual.g, usual.b))), 1.0, 2.6);`,
};

export function ballColor(
  { kind, tints }: Ball,
  map: Texture,
  ramp: Texture | undefined,
  sun: SunUniform,
): ShaderMaterial {
  const shown = brighten(tints);
  map.wrapS = map.wrapT = RepeatWrapping;
  return new ShaderMaterial({
    uniforms: {
      uSun: sun.uSun,
      tMap: { value: map },
      tRamp: { value: ramp ?? null },
      uTints: { value: vectors([0, 1, 2].map((i): Vec3 => shown[i] ?? [0, 0, 0])) },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
${HEAD}
uniform sampler2D tMap, tRamp;
uniform vec3 uTints[3];
vec4 pattern(vec2 at) { return texture2D(tMap, at); }
/** 和整张图的平均值差多少；各张图深浅差很多 */
float high;
vec3 byHeight() {
  vec3 low = mix(uTints[0], uTints[1], smoothstep(-1.2, 0.0, high));
  return mix(low, uTints[2], smoothstep(0.1, 2.2, high));
}
void main() {
  vec3 dir = normalize(vAt);
  // 展开图在两极挤成一团，换成从上往下投
  float belt = pattern(vUv).r;
  float cap = pattern(dir.xz * 0.35 + 0.5).r;
  float value = mix(belt, cap, smoothstep(0.7, 0.9, abs(dir.y)));
  float mean = textureLod(tMap, vec2(0.5), 20.0).r;
  high = (value - mean) / max(0.06, mean * 0.45);
  vec3 color = vec3(0.0), glow = vec3(0.0);
  ${PAINT[kind]}
  gl_FragColor = vec4(color * lit(0.05) + glow, 1.0);
}`,
  });
}
