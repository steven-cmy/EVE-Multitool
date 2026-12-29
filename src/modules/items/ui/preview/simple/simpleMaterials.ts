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
  /** 自己发的光 */
  glow?: Vec3;
  /** 低精度的那种没有后三张 */
  textures: {
    albedo?: string;
    material?: string;
    normal?: string;
    glow?: string;
    cutout?: string;
  };
}

/** 光从哪边来、直射光剩下几成，所有材质共用 */
export interface SunUniform {
  uSun: { value: Vector3 };
  uShade: { value: number };
}

/** 船体背光面、受光面和自己发光的亮度，照着渲染图调的 */
const HULL_DARK = 0.08;
const HULL_LEVEL = 1.7;
const HULL_GLOW = 1.4;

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
uniform float uShade;
varying vec2 vUv;
varying vec3 vAt, vFacing;
/** 背光面留一点，不然看不见形状；被别的天体挡住时只少直射的那一半 */
float lit(float dark, float facing) { return dark + (1.0 - dark) * max(0.0, facing) * uShade; }
`;

/** 一个顶点最多跟一根骨骼 */
const HULL_VERTEX = /* glsl */ `
#include <skinning_pars_vertex>
attribute vec4 tangentDir;
#ifdef USE_SKINNING
attribute float bone;
#endif
varying vec2 vUv;
varying vec3 vAt, vFacing;
varying vec4 vTangent;
void main() {
  mat4 place = modelMatrix;
  #ifdef USE_SKINNING
  place = place * getBoneMatrix(bone);
  #endif
  vUv = uv;
  vAt = position;
  vFacing = mat3(place) * normal;
  #ifdef BUMP
  vTangent = vec4(mat3(place) * tangentDir.xyz, tangentDir.w);
  #endif
  gl_Position = projectionMatrix * viewMatrix * place * vec4(position, 1.0);
}`;

/** 船体：四种材质的颜色按材质贴图选，再乘基础贴图 */
export function hullColor(
  area: SimpleArea,
  texture: (path: string | undefined) => Texture | undefined,
  sun: SunUniform,
): ShaderMaterial {
  const { albedo, material, normal, glow, cutout } = area.textures;
  const maps = {
    ALBEDO: texture(albedo),
    ZONE: texture(material),
    BUMP: texture(normal),
    GLOW: area.glow && texture(glow),
    CUTOUT: texture(cutout),
  };
  const defines = Object.entries(maps).flatMap(([name, map]) => (map ? [[name, '']] : []));
  return new ShaderMaterial({
    defines: Object.fromEntries(defines),
    uniforms: {
      ...sun,
      tAlbedo: { value: maps.ALBEDO ?? null },
      tZone: { value: maps.ZONE ?? null },
      tNormal: { value: maps.BUMP ?? null },
      tGlow: { value: maps.GLOW ?? null },
      tCutout: { value: maps.CUTOUT ?? null },
      uGlow: { value: new Vector3(...(area.glow ?? [0, 0, 0])) },
      uDiffuse: { value: vectors(area.materials.map((m) => m.diffuse)) },
      uFresnel: { value: vectors(area.materials.map((m) => m.fresnel)) },
    },
    vertexShader: HULL_VERTEX,
    fragmentShader: /* glsl */ `
${HEAD}
uniform sampler2D tAlbedo, tZone, tNormal, tGlow, tCutout;
uniform vec3 uDiffuse[4], uFresnel[4], uGlow;
varying vec4 vTangent;
void main() {
  #ifdef CUTOUT
  // 黑的是实心，白的是空的
  if (texture2D(tCutout, vUv).r >= 0.5) discard;
  #endif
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
  vec3 n = normalize(vFacing);
  #ifdef BUMP
  // 贴图只有两个通道，第三个自己算
  vec2 bump = texture2D(tNormal, vUv).rg * 2.0 - 1.0;
  vec3 t = normalize(vTangent.xyz);
  vec3 b = cross(n, t) * vTangent.w;
  n = normalize(t * bump.x + b * bump.y + n * sqrt(max(0.0, 1.0 - dot(bump, bump))));
  #endif
  color *= lit(${HULL_DARK.toFixed(2)}, dot(n, uSun)) * ${HULL_LEVEL.toFixed(2)};
  #ifdef GLOW
  color += texture2D(tGlow, vUv).r * uGlow * ${HULL_GLOW.toFixed(2)};
  #endif
  gl_FragColor = vec4(pow(color / (1.0 + color * 0.4), vec3(1.0 / 2.2)), 1.0);
}`,
  });
}

/** 半径 1 的球，贴图坐标和客户端的 planetsphere.gr2 一致 */
export function ballGeometry(): BufferGeometry {
  const sphere = new SphereGeometry(1, 96, 64);
  const uv = sphere.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) - 0.5, 1 - uv.getY(i));
  // 材质是按分区的数组
  sphere.addGroup(0, sphere.index!.count, 0);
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

/** 起伏有多明显，照着游戏截图调的 */
const RELIEF = 0.004;

/** 用高度图算坡度，只有固体的有起伏 */
const SLOPES = /* glsl */ `
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), dir) + vec3(1e-6, 0.0, 0.0));
  vec3 north = cross(dir, east);
  // 至少隔一个像素，远看时不会闪
  float gap = max(6.2832 / float(textureSize(tMap, 0).x), length(fwidth(dir)));
  vec2 du = vec2(gap / 6.2832 / max(0.05, length(dir.xz)), 0.0);
  vec2 dv = vec2(0.0, -gap / 3.1416);
  vec2 slope = vec2(
    heightAt(vUv + du, dir + east * gap) - heightAt(vUv - du, dir - east * gap),
    heightAt(vUv + dv, dir + north * gap) - heightAt(vUv - dv, dir - north * gap));
  slope *= ${RELIEF} / (2.0 * gap) / max(0.06, mean * 0.45);
  // 陡坡压住，免得发黑
  slope /= 1.0 + 1.5 * length(slope);
  vec3 n = normalize(dir - slope.x * east - slope.y * north);
  float sun = lit(0.05, max(0.0, dot(n, uSun)) * smoothstep(-0.05, 0.1, dot(dir, uSun)));`;
const SMOOTH = 'float sun = lit(0.05, dot(dir, uSun));';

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
      ...sun,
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
/** 展开图在两极挤成一团，换成从上往下投 */
float heightAt(vec2 at, vec3 dir) {
  return mix(pattern(at).r, pattern(dir.xz * 0.35 + 0.5).r, smoothstep(0.7, 0.9, abs(dir.y)));
}
/** 和整张图的平均值差多少；各张图深浅差很多 */
float high;
vec3 byHeight() {
  vec3 low = mix(uTints[0], uTints[1], smoothstep(-1.2, 0.0, high));
  return mix(low, uTints[2], smoothstep(0.1, 2.2, high));
}
void main() {
  vec3 dir = normalize(vAt);
  float mean = textureLod(tMap, vec2(0.5), 20.0).r;
  high = (heightAt(vUv, dir) - mean) / max(0.06, mean * 0.45);
  vec3 color = vec3(0.0), glow = vec3(0.0);
  ${PAINT[kind]}
  ${kind === 'height' || kind === 'lava' ? SLOPES : SMOOTH}
  gl_FragColor = vec4(color * sun + glow, 1.0);
}`,
  });
}
