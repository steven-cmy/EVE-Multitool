/**
 * 预览用的材质。
 *
 * CCP 没有公开船体着色器，这里按配方近似：材质贴图标明每处用四种材质里的哪一种，
 * 再叠加颜色、污渍、粗糙度、法线和发光贴图。光照由 three.js 的标准材质计算。
 */
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  GreaterDepth,
  LessEqualDepth,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  Vector3,
  Vector4,
} from 'three';
import type { HullArea, HullDecal, Placement, TextureName, Vec3 } from './modelApi';

export type TextureLookup = (path: string | undefined) => Texture | undefined;

const solid = (r: number, g: number, b: number): DataTexture => {
  const texture = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
};

/** 配方没写某张贴图时用的 */
const blankTextures = () => {
  const none = solid(0, 0, 0);
  const others: Partial<Record<TextureName, Texture>> = {
    albedo: solid(128, 128, 128),
    normal: solid(128, 128, 255),
    transparency: solid(255, 255, 255),
  };
  return (name: TextureName): Texture => others[name] ?? none;
};
const blank = blankTextures();

const vec = (value: Vec3) => new Vector3(...value);

export const placementMatrix = (at: Placement): Matrix4 =>
  new Matrix4().compose(vec(at.position), new Quaternion(...at.rotation), vec(at.scaling));

/** 船体和贴花共用：切线随法线一起变换，片元里按法线贴图改法线 */
const VERTEX_HEAD = /* glsl */ `
#include <common>
attribute vec4 tangentDir;
varying vec2 vHullUv;
varying vec3 vTangentDir;
varying vec3 vBinormalDir;
`;
const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
vHullUv = uv;
vTangentDir = normalize(normalMatrix * tangentDir.xyz);
vBinormalDir = normalize(normalMatrix * cross(normal, tangentDir.xyz) * tangentDir.w);
`;
const FRAGMENT_HEAD = /* glsl */ `
#include <common>
varying vec2 vHullUv;
varying vec3 vTangentDir;
varying vec3 vBinormalDir;
uniform sampler2D tNormal;
vec3 surfaceFresnel;
float surfaceRoughness;
vec3 bumped(vec2 rg, vec3 n) {
  vec2 xy = rg * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return normalize(vTangentDir * xy.x + vBinormalDir * xy.y + n * z);
}
`;
/** 反光色由配方直接给出，不用标准材质的金属度算法 */
const SPECULAR = /* glsl */ `
#include <lights_physical_fragment>
material.diffuseContribution = diffuseColor.rgb;
material.specularColor = surfaceFresnel;
`;

const patch = (
  material: MeshStandardMaterial,
  uniforms: Record<string, { value: unknown }>,
  parts: { vertexHead?: string; vertexBody?: string; head: string; surface: string; glow?: string },
) => {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_HEAD + (parts.vertexHead ?? ''))
      .replace('#include <begin_vertex>', VERTEX_BODY + (parts.vertexBody ?? ''));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_HEAD + parts.head)
      .replace('#include <map_fragment>', parts.surface)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = surfaceRoughness;')
      .replace(
        '#include <normal_fragment_maps>',
        'normal = bumped(texture2D(tNormal, vHullUv).rg, normal);',
      )
      .replace('#include <lights_physical_fragment>', SPECULAR)
      .replace('#include <emissivemap_fragment>', parts.glow ?? '');
  };
};

const HULL_SURFACE = /* glsl */ `
float zone = texture2D(tMaterial, vHullUv).r * 3.0;
vec4 share = max(vec4(0.0), 1.0 - abs(zone - vec4(0.0, 1.0, 2.0, 3.0)));
vec3 kDiffuse = uDiffuse[0] * share.x + uDiffuse[1] * share.y + uDiffuse[2] * share.z + uDiffuse[3] * share.w;
vec3 kFresnel = uFresnel[0] * share.x + uFresnel[1] * share.y + uFresnel[2] * share.z + uFresnel[3] * share.w;
vec3 kDust = uDust[0] * share.x + uDust[1] * share.y + uDust[2] * share.z + uDust[3] * share.w;
vec3 paint = pow(texture2D(tAlbedo, vHullUv).rgb, vec3(2.2));
float dirt = texture2D(tDirt, vHullUv).r * 0.6;
float rough = texture2D(tRoughness, vHullUv).r;
diffuseColor.rgb = mix(kDiffuse * paint, kDust, dirt);
surfaceFresnel = kFresnel * (paint * 2.5 + 0.4) * (1.0 - dirt);
surfaceRoughness = clamp(1.0 - dot(uGloss, share) * (1.0 - rough * 0.5), 0.12, 1.0);
`;

export function hullMaterial(area: HullArea, texture: TextureLookup): MeshStandardMaterial {
  const map = (name: TextureName) => ({ value: texture(area.textures[name]) ?? blank(name) });
  // 玻璃和帆板是单层面片
  const thin = area.type === 'Glass' || area.type === 'Sails';
  const material = new MeshStandardMaterial(thin ? { side: DoubleSide } : {});
  patch(
    material,
    {
      tAlbedo: map('albedo'),
      tDirt: map('dirt'),
      tGlow: map('glow'),
      tMaterial: map('material'),
      tNormal: map('normal'),
      tRoughness: map('roughness'),
      uDiffuse: { value: area.materials.map((m) => vec(m.diffuse)) },
      uFresnel: { value: area.materials.map((m) => vec(m.fresnel)) },
      uDust: { value: area.materials.map((m) => vec(m.dust)) },
      uGloss: { value: new Vector4(...area.materials.map((m) => m.gloss)) },
      uGlow: { value: vec(area.glow).multiplyScalar(area.heat ? 0.6 : 0.3) },
    },
    {
      head: /* glsl */ `
uniform sampler2D tAlbedo, tDirt, tGlow, tMaterial, tRoughness;
uniform vec3 uDiffuse[4], uFresnel[4], uDust[4], uGlow;
uniform vec4 uGloss;
`,
      surface: HULL_SURFACE,
      glow: 'totalEmissiveRadiance += texture2D(tGlow, vHullUv).r * uGlow;',
    },
  );
  return material;
}

/** 贴花的盒子坐标范围是 -1 到 1，沿 x 轴投到船体表面 */
const BOX_VERTEX = {
  head: /* glsl */ `
uniform mat4 uToBox;
varying vec3 vBox;
`,
  body: /* glsl */ `
vBox = (uToBox * vec4(position, 1.0)).xyz;
`,
};
const BOX_FRAGMENT = /* glsl */ `
varying vec3 vBox;
vec2 boxUv() { return vec2(vBox.y, vBox.z) * 0.5 + 0.5; }
bool outsideBox() { return any(greaterThan(abs(vBox), vec3(1.0))); }
`;

const toBox = (decal: HullDecal) => ({ value: placementMatrix(decal).invert() });

/** 编号、条纹、势力徽标 */
export function decalMaterial(
  decal: HullDecal,
  hull: HullArea,
  texture: TextureLookup,
): MeshStandardMaterial {
  const map = (name: TextureName) => ({ value: texture(decal.textures[name]) ?? blank(name) });
  const material = new MeshStandardMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  patch(
    material,
    {
      uToBox: toBox(decal),
      tNormal: { value: texture(hull.textures.normal) ?? blank('normal') },
      tDirt: { value: texture(hull.textures.dirt) ?? blank('dirt') },
      tAlbedo: map('albedo'),
      tFresnel: map('fresnel'),
      tRoughness: map('roughness'),
      tAlpha: map('transparency'),
    },
    {
      vertexHead: BOX_VERTEX.head,
      vertexBody: BOX_VERTEX.body,
      head: /* glsl */ `
uniform sampler2D tAlbedo, tFresnel, tRoughness, tAlpha, tDirt;
${BOX_FRAGMENT}`,
      surface: /* glsl */ `
if (outsideBox()) discard;
vec2 at = boxUv();
diffuseColor.rgb = pow(texture2D(tAlbedo, at).rgb, vec3(2.2)) * (1.0 - texture2D(tDirt, vHullUv).r * 0.5);
diffuseColor.a = texture2D(tAlpha, at).r;
surfaceFresnel = texture2D(tFresnel, at).rgb;
surfaceRoughness = clamp(texture2D(tRoughness, at).r, 0.12, 1.0);
`,
    },
  );
  return material;
}

/** 航行灯：按配方闪烁。平时是最小尺寸，每次闪 0.2 秒：前 0.05 秒升到最大，再落回 */
export const lightMaterial = (): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixels: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
uniform float uTime, uPixels;
attribute vec3 tint;
/** 频率、相位、最小尺寸、最大尺寸 */
attribute vec4 blink;
varying vec3 vTint;
void main() {
  float size = blink.z;
  if (blink.x > 0.0) {
    float seconds = fract(uTime * blink.x + blink.y) / blink.x;
    float level = seconds < 0.05 ? seconds / 0.05 : max(0.0, 1.0 - (seconds - 0.05) / 0.15);
    size = mix(blink.z, blink.w, level);
  }
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  // 灯在船体表面上，往镜头方向挪一点，免得被表面切掉一半
  gl_Position.z -= 0.0004 * gl_Position.w;
  float pixels = size * uPixels / gl_Position.w;
  // 小于 1 像素时变暗，不再缩小
  gl_PointSize = max(pixels, 1.0);
  vTint = tint * min(1.0, pixels * pixels);
}`,
    fragmentShader: /* glsl */ `
varying vec3 vTint;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float glow = pow(max(0.0, 1.0 - r), 2.0) + 0.6 * smoothstep(0.35, 0.0, r);
  gl_FragColor = vec4(vTint * glow * 2.0, glow);
  #include <colorspace_fragment>
}`,
  });

export type MarkKind = 'killmark' | 'corporation' | 'alliance';
export const MARK_COLORS: Record<MarkKind, string> = {
  killmark: '#ff7a45',
  corporation: '#4fc3f7',
  alliance: '#ffd54f',
};

/** 占位图：击杀标记画成计数划，徽标画成盾形 */
export function markTexture(kind: MarkKind): CanvasTexture {
  const canvas = document.createElement('canvas');
  // 击杀标记是横条，约 3:1
  const [w, h] = kind === 'killmark' ? [768, 256] : [256, 256];
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d')!;
  pen.strokeStyle = '#fff';
  pen.lineJoin = 'round';
  pen.lineCap = 'round';
  pen.lineWidth = 14;
  pen.strokeRect(7, 7, w - 14, h - 14);
  pen.beginPath();
  if (kind === 'killmark') {
    for (const left of [120, 440]) {
      for (let i = 0; i < 4; i++) {
        pen.moveTo(left + i * 52, 64);
        pen.lineTo(left + i * 52, 192);
      }
      pen.moveTo(left - 34, 176);
      pen.lineTo(left + 190, 80);
    }
  } else {
    pen.moveTo(128, 50);
    pen.lineTo(194, 74);
    pen.quadraticCurveTo(194, 168, 128, 208);
    pen.quadraticCurveTo(62, 168, 62, 74);
    pen.closePath();
    if (kind === 'alliance') {
      pen.moveTo(128, 50);
      pen.lineTo(128, 208);
      pen.moveTo(64, 116);
      pen.lineTo(192, 116);
    }
  }
  pen.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * 位置高亮。贴在船体上的（击杀标记）按贴花盒子取坐标，单独的面片（徽标）用自己的贴图坐标。
 * `hidden` 只画被船体挡住的部分，淡一些。
 */
export function markMaterial(
  kind: MarkKind,
  map: Texture,
  hidden: boolean,
  decal?: HullDecal,
): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(MARK_COLORS[kind]) },
      uAlpha: { value: hidden ? 0.3 : 1 },
      tMark: { value: map },
      uToBox: decal ? toBox(decal) : { value: new Matrix4() },
    },
    defines: decal ? { IN_BOX: '' } : {},
    transparent: true,
    depthWrite: false,
    depthFunc: hidden ? GreaterDepth : LessEqualDepth,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
varying vec2 vUv;
${BOX_VERTEX.head}
void main() {
  vUv = uv;
  ${BOX_VERTEX.body}
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform sampler2D tMark;
varying vec2 vUv;
${BOX_FRAGMENT}
void main() {
  vec2 at = vUv;
  #ifdef IN_BOX
    if (outsideBox()) discard;
    at = boxUv();
  #endif
  float ink = texture2D(tMark, at).a;
  gl_FragColor = vec4(uColor, mix(0.4, 1.0, ink) * uAlpha);
  #include <colorspace_fragment>
}`,
  });
}
