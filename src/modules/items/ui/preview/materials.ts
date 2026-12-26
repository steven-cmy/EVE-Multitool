/**
 * 预览用的材质。
 *
 * CCP 没有公开船体着色器，这里按配方近似：材质贴图标明每处用四种材质里的哪一种，
 * 再叠加颜色、污渍、粗糙度、法线和发光贴图。光照由 three.js 的标准材质计算。
 */
import {
  AdditiveBlending,
  CustomBlending,
  DataTexture,
  DoubleSide,
  Matrix4,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Quaternion,
  ShaderMaterial,
  type Texture,
  Vector3,
  Vector4,
} from 'three';
import type {
  Hologram,
  HullArea,
  HullDecal,
  PatternLayer,
  Placement,
  TextureName,
  Vec3,
} from './modelApi';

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
varying vec3 vHullAt;
`;
const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
vHullUv = uv;
vHullAt = position;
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

/** 涂装图案：贴图越亮，越换成图案的材质 */
const PATTERN_HEAD = /* glsl */ `
varying vec3 vHullAt;
uniform sampler2D tPattern[2];
uniform mat4 uToPattern[2];
/** 前两个数是横竖两个方向：0 重复，1 边缘延伸，2 外面没有；第三个数是左右对称 */
uniform vec3 uPatternWrap[2];
uniform vec4 uPatternTargets[2];
uniform vec3 uPatternDiffuse[2], uPatternFresnel[2], uPatternDust[2];
uniform float uPatternGloss[2];
float patternAt(sampler2D map, mat4 toPattern, vec3 wrap) {
  // 对称的一侧翻过来取；导数也跟着翻，中线上才不会取错贴图级别
  vec3 side = vec3(wrap.z > 0.5 && vHullAt.x < 0.0 ? -1.0 : 1.0, 1.0, 1.0);
  mat3 turn = mat3(toPattern);
  vec2 at = (toPattern * vec4(vHullAt * side, 1.0)).yz * 0.5 + 0.5;
  vec2 dx = (turn * (dFdx(vHullAt) * side)).yz * 0.5;
  vec2 dy = (turn * (dFdy(vHullAt) * side)).yz * 0.5;
  vec2 edge = 0.5 / vec2(textureSize(map, 0));
  vec2 kept = mix(at, clamp(at, edge, 1.0 - edge), step(0.5, wrap.xy));
  vec2 outside = step(1.5, wrap.xy) * step(0.5, abs(at - 0.5));
  return textureGrad(map, kept, dx, dy).r * (1.0 - max(outside.x, outside.y));
}
void applyPattern(float amount, int n, inout vec3 d[4], inout vec3 f[4], inout vec3 u[4], inout vec4 g) {
  vec4 weight = uPatternTargets[n] * amount;
  for (int i = 0; i < 4; i++) {
    d[i] = mix(d[i], uPatternDiffuse[n], weight[i]);
    f[i] = mix(f[i], uPatternFresnel[n], weight[i]);
    u[i] = mix(u[i], uPatternDust[n], weight[i]);
  }
  g = mix(g, vec4(uPatternGloss[n]), weight);
}
`;

const patternUniforms = (area: HullArea, layers: PatternLayer[], texture: TextureLookup) => {
  // 数组长度固定是 2，缺的一层什么都不盖
  const two = <T>(read: (layer: PatternLayer) => T, none: T) => ({
    value: [0, 1].map((n) => (layers[n] ? read(layers[n]) : none)),
  });
  const material = (layer: PatternLayer) =>
    typeof layer.material === 'number' ? area.materials[layer.material]! : layer.material;
  const wrap = { repeat: 0, clamp: 1, border: 2 };
  return {
    tPattern: two((layer) => texture(layer.texture) ?? blank('dirt'), blank('dirt')),
    uToPattern: two((layer) => placementMatrix(layer).invert(), new Matrix4()),
    uPatternWrap: two(
      ({ wrap: [u, v], mirrored }) => new Vector3(wrap[u], wrap[v], mirrored ? 1 : 0),
      new Vector3(),
    ),
    uPatternTargets: two((layer) => new Vector4(...layer.targets), new Vector4(0, 0, 0, 0)),
    uPatternDiffuse: two((layer) => vec(material(layer).diffuse), new Vector3()),
    uPatternFresnel: two((layer) => vec(material(layer).fresnel), new Vector3()),
    uPatternDust: two((layer) => vec(material(layer).dust), new Vector3()),
    uPatternGloss: two((layer) => material(layer).gloss, 0),
  };
};

const HULL_SURFACE = /* glsl */ `
float zone = texture2D(tMaterial, vHullUv).r * 3.0;
vec4 share = max(vec4(0.0), 1.0 - abs(zone - vec4(0.0, 1.0, 2.0, 3.0)));
vec3 diffuses[4] = uDiffuse;
vec3 fresnels[4] = uFresnel;
vec3 dusts[4] = uDust;
vec4 glosses = uGloss;
#ifdef PATTERNED
applyPattern(patternAt(tPattern[0], uToPattern[0], uPatternWrap[0]), 0, diffuses, fresnels, dusts, glosses);
applyPattern(patternAt(tPattern[1], uToPattern[1], uPatternWrap[1]), 1, diffuses, fresnels, dusts, glosses);
#endif
vec3 kDiffuse = diffuses[0] * share.x + diffuses[1] * share.y + diffuses[2] * share.z + diffuses[3] * share.w;
vec3 kFresnel = fresnels[0] * share.x + fresnels[1] * share.y + fresnels[2] * share.z + fresnels[3] * share.w;
vec3 kDust = dusts[0] * share.x + dusts[1] * share.y + dusts[2] * share.z + dusts[3] * share.w;
vec3 paint = pow(texture2D(tAlbedo, vHullUv).rgb, vec3(2.2));
float dirt = texture2D(tDirt, vHullUv).r * 0.6;
float rough = texture2D(tRoughness, vHullUv).r;
diffuseColor.rgb = mix(kDiffuse * paint, kDust, dirt);
surfaceFresnel = kFresnel * (paint * 2.5 + 0.4) * (1.0 - dirt);
surfaceRoughness = clamp(1.0 - dot(glosses, share) * (1.0 - rough * 0.5), 0.12, 1.0);
`;

export function hullMaterial(
  area: HullArea,
  pattern: PatternLayer[],
  texture: TextureLookup,
): MeshStandardMaterial {
  const map = (name: TextureName) => ({ value: texture(area.textures[name]) ?? blank(name) });
  // 玻璃和帆板是单层面片
  const thin = area.type === 'Glass' || area.type === 'Sails';
  const material = new MeshStandardMaterial(thin ? { side: DoubleSide } : {});
  const patterned = area.patterned && pattern.length > 0;
  // three.js 按 defines 区分编译结果，有图案和没图案的不会混用
  if (patterned) material.defines = { ...material.defines, PATTERNED: '' };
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
      ...(patterned && patternUniforms(area, pattern, texture)),
    },
    {
      head: /* glsl */ `
uniform sampler2D tAlbedo, tDirt, tGlow, tMaterial, tRoughness;
uniform vec3 uDiffuse[4], uFresnel[4], uDust[4], uGlow;
uniform vec4 uGloss;
${patterned ? PATTERN_HEAD : ''}`,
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
export const lightMaterial = (time: { value: number }): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { uTime: time, uPixels: { value: 1 } },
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

/** 标记共用的量 */
export interface MarkUniforms {
  /** 平时是 1，按“查看位置”后亮一下 */
  boost: { value: number };
  hologram: HologramUniforms;
}

const OVER_HULL = {
  transparent: true,
  depthWrite: false,
  // 颜色在片元里已经乘过透明度：亮的部分叠加在船体上，暗的部分透出船体
  premultipliedAlpha: true,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  polygonOffset: true,
  polygonOffsetFactor: -4,
  polygonOffsetUnits: -4,
};

export type HologramUniforms = ReturnType<typeof hologramUniforms>;

/**
 * 全息投影的贴图和参数。`still` 是系统设置了减少动态效果，这时没有移动的亮带。
 * 客户端配方里没有这组参数时，只剩半透明。
 */
export const hologramUniforms = (
  hologram: Hologram | undefined,
  texture: TextureLookup,
  time: { value: number },
  still: boolean,
) => {
  const white = blank('transparency');
  return {
    tNoise: { value: texture(hologram?.noise) ?? white },
    tPulse: { value: texture(hologram?.pulse) ?? white },
    tLines: { value: texture(hologram?.lines) ?? white },
    uNoiseScale: { value: new Vector4(...(hologram?.noiseScale ?? [1, 1, 0, 0])) },
    uPulseScale: { value: new Vector4(...(hologram?.pulseScale ?? [1, 1, 0, 0])) },
    uScroll: { value: new Vector4(...(hologram?.scroll ?? [0, 0, 0, 0])) },
    uHoloColor: { value: vec(hologram?.color ?? [1, 1, 1]) },
    uTime: time,
    uScan: { value: !still },
  };
};

/**
 * 着色器没有公开，按贴图和参数的含义拼：干扰纹 × 亮带 × 扫描线。
 * `at` 的第二个数从上往下是 0 到 1；亮带贴图下沿最亮、往上拖尾，正好是往下扫的样子。
 */
const HOLOGRAM = /* glsl */ `
uniform sampler2D tNoise, tPulse, tLines;
uniform vec4 uNoiseScale, uPulseScale, uScroll;
uniform vec3 uHoloColor;
uniform float uTime, uBoost;
uniform bool uScan;
/** 亮带里是 0 到 1，别处是 0。贴图上亮带之外的底色是 0.23 */
float scanAt(vec2 at) {
  if (!uScan) return 0.0;
  vec2 pulseAt = at * uPulseScale.xy + uPulseScale.zw + fract(uScroll.zw * uTime);
  return clamp((pow(texture2D(tPulse, pulseAt).r, 2.2) - 0.23) / 0.72, 0.0, 1.0);
}
vec4 projected(vec3 color, float ink, vec2 at) {
  float scan = scanAt(at);
  float noise = texture2D(tNoise, at * uNoiseScale.xy + uNoiseScale.zw + fract(uScroll.xy * uTime)).r;
  // 远看时扫描线比像素还细，换成平均亮度，免得出摩尔纹
  float dense = smoothstep(0.004, 0.012, fwidth(at.y));
  float lines = mix(texture2D(tLines, at).r, 0.8, dense);
  float light = noise * lines * (0.16 + 1.1 * scan) * uBoost;
  float alpha = ink * (0.3 + 0.2 * scan);
  return vec4(color * light * ink, alpha);
}
`;

/**
 * 击杀标记。一条分三行九列，三行依次是贴图里从小到大的三种图标，代表 1、10、100 次击杀；
 * 每行亮几个就是那一位的数字，最多 999。排列方式按贴图和贴花的比例推出来的，着色器没有公开。
 * 配方里只有颜色，投影效果用徽标的那一组参数。
 */
export function killmarkMaterial(
  decal: HullDecal,
  texture: TextureLookup,
  kills: { value: number },
  { boost, hologram }: MarkUniforms,
): ShaderMaterial {
  return new ShaderMaterial({
    ...OVER_HULL,
    uniforms: {
      ...hologram,
      uColor: { value: vec(decal.glow ?? [1, 1, 1]) },
      uKills: kills,
      uBoost: boost,
      tMark: { value: texture(decal.textures.transparency) ?? blank('transparency') },
      uToBox: toBox(decal),
    },
    vertexShader: /* glsl */ `
${BOX_VERTEX.head}
void main() {
  ${BOX_VERTEX.body}
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uKills;
uniform sampler2D tMark;
${BOX_FRAGMENT}
${HOLOGRAM}
void main() {
  vec4 color = projected(uColor * 4.0, 1.0, boxUv());
  if (outsideBox()) discard;
  vec2 at = boxUv() * vec2(9.0, 1.0);
  float row = min(floor(at.y * 3.0), 2.0);
  float digit = mod(floor(uKills / pow(10.0, row) + 0.001), 10.0);
  if (floor(at.x) >= digit) discard;
  float ink = textureGrad(tMark, vec2(fract(at.x), at.y), dFdx(at), dFdy(at)).r;
  gl_FragColor = color * ink;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** 军团和联盟徽标：面片上投影徽标图。`mirrored` 是从面片背面看的，左右翻转 */
export function logoMaterial(
  map: { value: Texture | null },
  mirrored: boolean,
  { boost, hologram }: MarkUniforms,
): ShaderMaterial {
  return new ShaderMaterial({
    ...OVER_HULL,
    side: DoubleSide,
    uniforms: { ...hologram, tLogo: map, uBoost: boost, uMirrored: { value: mirrored } },
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tLogo;
uniform bool uMirrored;
varying vec2 vUv;
${HOLOGRAM}
void main() {
  // 贴图第一行在上面
  vec2 at = vec2(uMirrored ? 1.0 - vUv.x : vUv.x, 1.0 - vUv.y);
  vec4 logo = texture2D(tLogo, at);
  gl_FragColor = projected(pow(logo.rgb, vec3(2.2)) * uHoloColor, logo.a, at);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
