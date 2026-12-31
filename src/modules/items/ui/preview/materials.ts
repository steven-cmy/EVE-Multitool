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
  RED_RGTC1_Format,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import type { LampUniforms } from './effects';
import type {
  EnergyArea,
  Hologram,
  HullArea,
  HullDecal,
  HullOverlay,
  PatternLayer,
  Placement,
  TextureName,
  Vec3,
} from './modelApi';

export type TextureLookup = (path: string | undefined) => Texture | undefined;

const solid = (r: number, g: number, b: number, a = 255): DataTexture => {
  const texture = new DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  texture.needsUpdate = true;
  return texture;
};

/** 配方没写某张贴图时用的 */
const blankTextures = () => {
  const none = solid(0, 0, 0);
  const others: Partial<Record<TextureName, Texture>> = {
    albedo: solid(128, 128, 128),
    alphaThreshold: solid(23, 23, 20, 13),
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
varying vec3 vPosedAt;
`;
const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
vHullUv = uv;
// 贴花和图案按没变形时的位置投，灯按现在的位置照
vHullAt = position;
vPosedAt = (modelMatrix * vec4(position, 1.0)).xyz;
mat3 posed = normalMatrix;
#ifdef USE_SKINNING
vPosedAt = (modelMatrix * boneMatX * vec4(position, 1.0)).xyz;
posed = normalMatrix * mat3(boneMatX);
#endif
vTangentDir = normalize(posed * tangentDir.xyz);
vBinormalDir = normalize(posed * cross(normal, tangentDir.xyz) * tangentDir.w);
`;
const FRAGMENT_HEAD = /* glsl */ `
#include <common>
varying vec2 vHullUv;
varying vec3 vTangentDir;
varying vec3 vBinormalDir;
varying vec3 vHullAt;
varying vec3 vPosedAt;
uniform sampler2D tNormal;
uniform sampler2D tLamps, tLampProfiles;
uniform int uLamps;
/** 1 是信息窗口里的灯光，见 LampUniforms */
uniform float uStudio;
vec3 surfaceFresnel;
float surfaceRoughness;
vec2 sailLean = vec2(0.0);
vec3 bumped(vec2 rg, vec3 n) {
  vec2 xy = rg * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return normalize(vTangentDir * xy.x + vBinormalDir * xy.y + n * z);
}
`;
/** 油膜的反光颜色占多少，对照四张游戏截图量的 */
const FILM_AMOUNT = 0.03;
const FILM_SHINE = 2.5;
/**
 * 油膜在船体下方反出的深蓝色细环。贴图和配方里都没有这个图案，形状和看的角度的等高线一致，
 * 所以按角度画：颜色和粗细对着 Sleepless Preserver 的截图量的，只在朝下的面上有
 */
const FILM_RING = { color: [0.0065, 0.047, 0.29], at: 0.86, wide: 0.014 };
/** 反光色由配方直接给出，不用标准材质的金属度算法 */
const SPECULAR = /* glsl */ `
#include <lights_physical_fragment>
material.diffuseContribution = diffuseColor.rgb;
material.specularColor = surfaceFresnel;
#ifdef FILM
// 油膜：看的角度不同，反光的颜色不同
float facing = abs(dot(normal, normalize(vViewPosition)));
vec3 film = pow(texture2D(tFilm, vec2(facing, 0.5)).rgb, vec3(2.2));
float down = dot(inverseTransformDirection(normal, viewMatrix), vec3(0.0, -1.0, 0.0));
float ring = 1.0 - smoothstep(0.0, ${FILM_RING.wide.toFixed(3)}, abs(facing - ${FILM_RING.at.toFixed(2)}));
totalEmissiveRadiance += vec3(${FILM_RING.color.join(', ')}) * ring * smoothstep(0.1, 0.4, down) * (1.0 - smoothstep(0.15, 0.4, surfaceRoughness));
material.specularColor *= mix(vec3(1.0), film * ${FILM_SHINE.toFixed(1)}, ${FILM_AMOUNT.toFixed(2)});
#endif
// 太阳和灯照出的高光读的是这个
material.specularColorBlended = material.specularColor;
`;

/** 信息窗口的明暗曲线：先提亮多少，和亮部收得多快。对照 16 张游戏截图定的 */
const STUDIO_GAIN = 1.3;
const STUDIO_SHOULDER = 0.55;
const TONE = /* glsl */ `
#if defined( TONE_MAPPING )
if (uStudio > 0.5) {
  vec3 x = gl_FragColor.rgb * ${STUDIO_GAIN.toFixed(2)};
  gl_FragColor.rgb = 1.0 - exp(-x * (1.0 + ${STUDIO_SHOULDER.toFixed(2)} * x));
} else {
  gl_FragColor.rgb = toneMapping(gl_FragColor.rgb);
}
#endif
`;

/**
 * 船体附带的小灯逐盏照到这一点上。衰减公式没有公开：按距离平方衰减，到半径处为零，
 * 内半径让灯跟前不至于过亮。
 */
const LAMPS = /* glsl */ `
#include <lights_fragment_begin>
{
  float ownRoughness = material.roughness;
  for (int i = 0; i < uLamps; i++) {
    vec4 place = texelFetch(tLamps, ivec2(0, i), 0);
    vec3 toLamp = place.xyz - vPosedAt;
    float far2 = dot(toLamp, toLamp);
    if (far2 >= place.w * place.w) continue;
    vec4 tint = texelFetch(tLamps, ivec2(1, i), 0);
    vec4 aim = texelFetch(tLamps, ivec2(2, i), 0);
    vec2 extra = texelFetch(tLamps, ivec2(3, i), 0).xy;
    float far = sqrt(far2);
    toLamp /= max(far, 1e-3);
    float ahead = -dot(toLamp, aim.xyz);
    float share = far2 / (place.w * place.w);
    float level = (1.0 - share * share) * (1.0 - share * share) / (far2 + tint.w * tint.w + 1.0);
    if (aim.w > 0.0) {
      float inside = clamp((ahead - aim.w) / max(1e-4, extra.x - aim.w), 0.0, 1.0);
      level *= inside * inside;
    }
    if (extra.y >= 0.0) {
      ivec2 size = textureSize(tLampProfiles, 0);
      float at = clamp(0.5 - 0.5 * ahead, 0.0, 1.0) * float(size.x - 1);
      int row = int(extra.y);
      level *= mix(
        texelFetch(tLampProfiles, ivec2(int(at), row), 0).r,
        texelFetch(tLampProfiles, ivec2(min(int(at) + 1, size.x - 1), row), 0).r,
        fract(at));
    }
    if (level <= 1e-5) continue;
    material.roughness = min(1.0, ownRoughness + pow(clamp(tint.w / far, 0.0, 0.8), 4.0));
    IncidentLight lamp;
    lamp.color = tint.rgb * level;
    lamp.direction = normalize(mat3(viewMatrix) * toLamp);
    lamp.visible = true;
    RE_Direct(lamp, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
  material.roughness = ownRoughness;
}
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
        'normal = bumped(texture2D(tNormal, vHullUv).rg + sailLean, normal);',
      )
      .replace('#include <lights_physical_fragment>', SPECULAR)
      .replace('#include <lights_fragment_begin>', LAMPS)
      .replace('#include <emissivemap_fragment>', parts.glow ?? '')
      .replace('#include <tonemapping_fragment>', TONE);
  };
};

/** 涂装图案：贴图越亮，越换成图案的材质 */
const PATTERN_HEAD = /* glsl */ `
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
  // 停在所用贴图级别的边缘半格处，不然会混进对面那条边的颜色
  vec2 size = vec2(textureSize(map, 0));
  float level = ceil(log2(max(1.0, max(length(dx * size), length(dy * size)))));
  vec2 edge = min(vec2(0.5), 0.5 * exp2(level) / size);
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

/** 烧痕的过渡有多宽，烧到的地方反多少光、多粗糙；都是推断的 */
const BURN_EDGE = 0.3;
const BURNT_SHINE = 0.012;
const BURNT_ROUGHNESS = 0.95;

/** 帆板反光比配方里的数值亮多少，对照游戏截图定的 */
const SAIL_SHINE = 9;

/** 细节贴图：红绿是法线，透明通道是接缝；接缝处换成配方给的颜色 */
const DETAIL_HEAD = /* glsl */ `
uniform sampler2D tDetail[3];
uniform vec3 uDetail[3], uDetailAlbedo, uDetailFresnel;
uniform vec4 uDetailSelector;
float seam = 0.0;
void addDetail(sampler2D map, vec3 at, float amount) {
  float c = cos(at.z), s = sin(at.z);
  vec4 texel = texture2D(map, mat2(c, s, -s, c) * vHullUv * at.x);
  float weight = at.x > 0.0 ? at.y * amount : 0.0;
  sailLean += (texel.rg - 0.5) * weight;
  seam = max(seam, texel.a * weight);
}
`;

const HULL_SURFACE = /* glsl */ `
#ifdef CUT
if (vHeight < uCut) discard;
#endif
#ifdef CLIP
// 遮罩里黑的是实心，白的是空的
if (texture2D(tMask, vHullUv).r >= 0.5) discard;
#endif
#ifdef GLASS
diffuseColor.a = texture2D(tMask, vHullUv).r;
#endif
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
// 有的涂装颜色远大于 1（发亮的橙色）。开着天空盒时逐个通道压回来，保住色相；信息窗口里照原值用
float hot = smoothstep(1.0, 3.0, max(kDiffuse.r, max(kDiffuse.g, kDiffuse.b))) * (1.0 - uStudio);
diffuseColor.rgb = mix(mix(kDiffuse, pow(kDiffuse / (1.0 + kDiffuse), vec3(2.2)), hot) * paint, kDust, dirt * (1.0 - hot));
// 贴图的数值大反而更光滑
surfaceRoughness = clamp(1.0 - dot(glosses, share) * rough, 0.06, 1.0);
surfaceFresnel = min(vec3(1.0), kFresnel * (1.0 - dirt));
#ifdef DETAILED
float detailed = clamp(dot(uDetailSelector, share), 0.0, 1.0);
addDetail(tDetail[0], uDetail[0], detailed);
addDetail(tDetail[1], uDetail[1], detailed);
addDetail(tDetail[2], uDetail[2], detailed);
diffuseColor.rgb = mix(diffuseColor.rgb, uDetailAlbedo, seam);
surfaceFresnel = mix(surfaceFresnel, uDetailFresnel, seam);
#endif
#ifdef SAILS
// 帆板：细密的蓝色网格。纹样太密时换成平均值，免得出摩尔纹
vec2 meshAt = vHullUv * uSails.x;
vec2 lean = texture2D(tSails, meshAt).rg * 2.0 - 1.0;
sailLean = lean * uSails.z * (1.0 - smoothstep(0.3, 1.0, max(fwidth(meshAt.x), fwidth(meshAt.y))));
surfaceFresnel = kFresnel * vec3(0.8, 1.0, 1.25) * ${SAIL_SHINE.toFixed(1)} * (1.0 - 0.6 * min(1.0, dot(lean, lean)));
surfaceRoughness = 0.38;
#endif
float burnt = 0.0;
#ifdef BURN
// 顶点颜色越黑烧得越重；烟灰贴图的透明通道越大的地方越先烧到，边缘就碎了
vec4 ash = texture2D(tAsh, vHullUv * uBurn.x);
burnt = smoothstep(0.0, ${BURN_EDGE.toFixed(1)}, vBurnt * uBurn.y + ash.a - 1.0) * uBurn.z;
diffuseColor.rgb = mix(diffuseColor.rgb, pow(ash.rgb, vec3(uAshPower)) * uAshColor, burnt);
surfaceFresnel = mix(surfaceFresnel, vec3(${BURNT_SHINE}), burnt);
surfaceRoughness = mix(surfaceRoughness, ${BURNT_ROUGHNESS}, burnt);
#endif
`;

/** 炮台按展开后的高度截掉底座 */
const HEIGHT = /* glsl */ `
#ifdef USE_SKINNING
vHeight = (boneMatX * vec4(position, 1.0)).y;
#else
vHeight = position.y;
#endif
`;

export function hullMaterial(
  area: HullArea,
  pattern: PatternLayer[],
  texture: TextureLookup,
  lamps: LampUniforms,
): MeshStandardMaterial {
  const map = (name: TextureName) => ({ value: texture(area.textures[name]) ?? blank(name) });
  // 玻璃和帆板是单层面片
  const thin = area.type === 'Glass' || area.type === 'Sails' || area.surface !== undefined;
  const material = new MeshStandardMaterial(thin ? { side: DoubleSide } : {});
  if (area.surface === 'glass') Object.assign(material, { transparent: true, depthWrite: false });
  const patterned = area.patterned && pattern.length > 0;
  // three.js 按 defines 区分编译结果，有图案和没图案的不会混用
  if (patterned) material.defines = { ...material.defines, PATTERNED: '' };
  const sails = area.type === 'Sails' && texture(area.textures.sailsDetail);
  if (sails) material.defines = { ...material.defines, SAILS: '' };
  const { details } = area;
  if (details) material.defines = { ...material.defines, DETAILED: '' };
  if (area.cut !== undefined) material.defines = { ...material.defines, CUT: '' };
  const film = texture(area.textures.oilFilmLookup);
  if (film) material.defines = { ...material.defines, FILM: '' };
  const { burn } = area;
  if (burn) material.defines = { ...material.defines, BURN: '' };
  const ash = texture(area.textures.alphaThreshold) ?? blank('alphaThreshold');
  // 镂空和透明的程度在 paintMask 贴图里（通用配方的 transparencyTextureName）
  const mask = area.surface && texture(area.textures.paintMask);
  if (mask) {
    material.defines = { ...material.defines, [area.surface === 'clip' ? 'CLIP' : 'GLASS']: '' };
  }
  patch(
    material,
    {
      ...lamps,
      ...(sails && {
        tSails: { value: sails },
        uSails: { value: new Vector4(...(area.sails ?? [80, 0, 0.15, 0.65])) },
      }),
      ...(details && {
        tDetail: {
          value: (['detail1', 'detail2', 'detail3'] as const).map(
            (name) => texture(area.textures[name]) ?? blank('normal'),
          ),
        },
        // 缺贴图的一层不画
        uDetail: {
          value: details.layers.map((layer, i) =>
            texture(area.textures[`detail${i + 1}` as TextureName]) ? vec(layer) : new Vector3(),
          ),
        },
        uDetailAlbedo: { value: vec(details.albedo) },
        uDetailFresnel: { value: vec(details.fresnel) },
        uDetailSelector: { value: new Vector4(...details.selector) },
      }),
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
      ...(mask && { tMask: { value: mask } }),
      ...(film && { tFilm: { value: film } }),
      ...(burn && {
        tAsh: { value: ash },
        uBurn: { value: new Vector3(burn.repeat, burn.strength, burn.most) },
        uAshColor: { value: vec(burn.color) },
        // 只有一个通道的贴图存的是线性值
        uAshPower: { value: (ash.format as number) === RED_RGTC1_Format ? 1 : 2.2 },
      }),
      ...(area.cut !== undefined && { uCut: { value: area.cut } }),
      uGlow: { value: vec(area.glow).multiplyScalar(area.heat ? 0.45 : 0.3) },
      ...(patterned && patternUniforms(area, pattern, texture)),
    },
    {
      vertexHead:
        (area.cut === undefined ? '' : 'varying float vHeight;\n') +
        (burn ? 'attribute float burnt;\nvarying float vBurnt;\n' : ''),
      vertexBody: (area.cut === undefined ? '' : HEIGHT) + (burn ? 'vBurnt = burnt;\n' : ''),
      head: /* glsl */ `
${area.cut === undefined ? '' : 'varying float vHeight;\nuniform float uCut;'}
uniform sampler2D tAlbedo, tDirt, tGlow, tMaterial, tRoughness;
uniform vec3 uDiffuse[4], uFresnel[4], uDust[4], uGlow;
uniform vec4 uGloss;
${sails ? 'uniform sampler2D tSails;\nuniform vec4 uSails;' : ''}
${mask ? 'uniform sampler2D tMask;' : ''}
${film ? 'uniform sampler2D tFilm;' : ''}
${burn ? 'varying float vBurnt;\nuniform sampler2D tAsh;\nuniform vec3 uBurn, uAshColor;\nuniform float uAshPower;' : ''}
${patterned ? PATTERN_HEAD : ''}
${details ? DETAIL_HEAD : ''}`,
      surface: HULL_SURFACE,
      // 信息窗口里舷窗要暗一些
      glow: 'totalEmissiveRadiance += texture2D(tGlow, vHullUv).r * uGlow * mix(1.0, 0.2, uStudio) * (1.0 - burnt);',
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
  lamps: LampUniforms,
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
      ...lamps,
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

/** 破洞：洞里多亮、越往里暗得多快，船壳侧面看得到多深、什么颜色，焦痕多深；都是推断的 */
const HOLE_LEVEL = 0.4;
const HOLE_FADE = 0.5;
const HOLE_WALL = 0.06;
const HOLE_WALL_COLOR = 'vec3(0.03, 0.028, 0.026)';
const HOLE_SCORCH = 0.35;
/** 自由无人机涂装的破洞：洞口的余烬、断口里的余烬、洞里被映红的墙和灯各多亮；照游戏截图调的 */
const INFESTED = /^Infested_(Damage|Hole)_/;
const INFESTED_EMBER = '6.0';
const INFESTED_WALL_EMBER = '4.0';
const INFESTED_DECK = '1.0';
const INFESTED_LAMP = '2.0';
/** 其余涂装的破洞里只有灯，颜色是涂装的；照游戏截图调的 */
const HOLE_LAMP = '1.0';

/** 残骸船壳上的破洞：从洞口看进去是一间屋子，屋里的样子在一张立方体贴图里 */
export function holeMaterial(
  decal: HullDecal,
  hull: HullArea,
  texture: TextureLookup,
  cube: TextureLookup,
  lamps: LampUniforms,
): MeshStandardMaterial {
  const map = (name: TextureName) => ({ value: texture(decal.textures[name]) ?? blank(name) });
  const deck = cube(decal.textures.insideCube);
  const material = new MeshStandardMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  // three.js 按 defines 区分着色器：没有 HOLE 时，缺了立方体贴图的破洞会错用普通贴花的着色器，整个不见
  material.defines = {
    ...material.defines,
    HOLE: '',
    ...(deck && { DECK: '' }),
    ...(INFESTED.test(decal.name) ? { INFESTED: '' } : decal.lamp && { LAMP: '' }),
  };
  patch(
    material,
    {
      ...lamps,
      uToBox: toBox(decal),
      tNormal: { value: texture(hull.textures.normal) ?? blank('normal') },
      tHole: map('hole'),
      tAlpha: map('transparency'),
      ...(deck && { tDeck: { value: deck } }),
      uGlow: { value: vec(decal.glow ?? [0, 0, 0]) },
      uLamp: { value: vec(decal.lamp ?? [0, 0, 0]) },
    },
    {
      vertexHead: `${BOX_VERTEX.head}varying vec3 vFromEye;\n`,
      vertexBody: /* glsl */ `${BOX_VERTEX.body}
mat4 toWorld = modelMatrix;
#ifdef USE_SKINNING
toWorld = modelMatrix * boneMatX;
#endif
vFromEye = position - (inverse(toWorld) * vec4(cameraPosition, 1.0)).xyz;
`,
      head: /* glsl */ `
uniform sampler2D tHole, tAlpha;
#ifdef DECK
uniform samplerCube tDeck;
#endif
uniform mat4 uToBox;
uniform vec3 uGlow, uLamp;
varying vec3 vFromEye;
${BOX_FRAGMENT}`,
      surface: /* glsl */ `
if (outsideBox()) discard;
vec2 at = boxUv();
vec4 hole = texture2D(tHole, at);
vec4 scorch = texture2D(tAlpha, at);
// 洞只在透明贴图里有；有的涂装洞形贴图是全白的，形状只画在透明贴图里
float cut = smoothstep(0.35, 0.65, hole.a) * scorch.a;
vec3 ember = pow(hole.rgb, vec3(2.2)) * uGlow * scorch.a;
#ifdef INFESTED
ember *= ${INFESTED_EMBER};
#endif
#ifdef LAMP
// 余烬只在洞口边上；洞形贴图全白的没有
ember *= 1.0 - hole.a;
#endif
float cover = max(max(scorch.a, cut), min(1.0, max(ember.r, max(ember.g, ember.b))));
if (cover < 0.004) discard;
// 视线继续往盒子里走，打到哪面墙就取哪里的贴图
vec3 d = normalize(mat3(uToBox) * vFromEye);
vec3 way = vec3(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0);
vec3 from = vec3(-way.x, vBox.yz);
vec3 steps = (way - from) / (way * max(abs(d), vec3(1e-6)));
float reach = min(steps.x, min(steps.y, steps.z));
#ifdef DECK
vec4 deck = textureCube(tDeck, from + d * reach);
vec3 inside = pow(deck.rgb, vec3(2.2)) * ${HOLE_LEVEL};
#ifdef INFESTED
inside += (pow(deck.rgb, vec3(2.2)) * ${INFESTED_DECK} + deck.a * ${INFESTED_LAMP}) * uGlow;
#endif
#ifdef LAMP
inside = deck.a * uLamp * ${HOLE_LAMP} * (1.0 + ${HOLE_FADE} * reach);
#endif
inside /= 1.0 + ${HOLE_FADE} * reach;
#else
vec3 inside = vec3(0.0);
#endif
// 断口有厚度：往里走一小段还没进洞的，是船壳的侧面
vec2 deeper = clamp(at + d.yz / max(abs(d.x), 0.25) * ${HOLE_WALL}, 0.0, 1.0);
float wall = 1.0 - smoothstep(0.35, 0.65, texture2D(tHole, deeper).a);
#ifdef INFESTED
inside = inside * (1.0 - wall) + pow(texture2D(tHole, deeper).rgb, vec3(2.2)) * uGlow * ${INFESTED_WALL_EMBER};
#else
inside = mix(inside, ${HOLE_WALL_COLOR}, wall);
#endif
diffuseColor = vec4(pow(scorch.rgb, vec3(2.2)) * ${HOLE_SCORCH} * (1.0 - cut), cover);
surfaceFresnel = vec3(${BURNT_SHINE}) * (1.0 - cut);
surfaceRoughness = ${BURNT_ROUGHNESS};
`,
      // 除以 cover，混合时会乘回来
      glow: 'totalEmissiveRadiance += (inside * cut + ember) / cover;',
    },
  );
  return material;
}

/** 盒子里只发光、不受光的贴花：跑道灯、灯带 */
const boxVertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
${BOX_VERTEX.head}
void main() {
  ${BOX_VERTEX.body}
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}`;

export const glowMaterial = (decal: HullDecal, texture: TextureLookup): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uColor: { value: vec(decal.glow ?? [1, 1, 1]) },
      tGlow: { value: texture(decal.textures.glow) ?? blank('glow') },
      tAlpha: { value: texture(decal.textures.transparency) ?? blank('transparency') },
      uToBox: toBox(decal),
    },
    vertexShader: boxVertex,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform sampler2D tGlow, tAlpha;
${BOX_FRAGMENT}
void main() {
  if (outsideBox()) discard;
  vec2 at = boxUv();
  float ink = texture2D(tAlpha, at).r;
  gl_FragColor = vec4(texture2D(tGlow, at).r * uColor * ink, ink);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });

/** 护盾、电弧：两层贴图各自移动，乘在一起；着色器没有公开，按参数名近似 */
export const energyMaterial = (
  { textures, color, fresnel, layers }: EnergyArea,
  texture: TextureLookup,
  time: { value: number },
): ShaderMaterial => {
  const two = (read: (layer: EnergyArea['layers'][number]) => [number, number]) => ({
    value: layers.map((layer) => new Vector2(...read(layer))),
  });
  const map = (path?: string) => ({ value: texture(path) ?? blank('transparency') });
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      tLayer1: map(textures.layer1),
      tLayer2: map(textures.layer2),
      tMask: map(textures.layerMask),
      uScale: two((layer) => layer.scale),
      uScroll: two((layer) => layer.scroll),
      uColor: { value: vec(color) },
      uFresnel: { value: new Vector2(...fresnel) },
      uTime: time,
    },
    vertexShader: /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec2 vUv;
varying vec3 vNormalDir, vToEye;
void main() {
  vUv = uv;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 view = modelViewMatrix * vec4(transformed, 1.0);
  vNormalDir = normalMatrix * objectNormal;
  vToEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tLayer1, tLayer2, tMask;
uniform vec2 uScale[2], uScroll[2], uFresnel;
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormalDir, vToEye;
void main() {
  vec3 one = texture2D(tLayer1, vUv * uScale[0] + fract(uScroll[0] * uTime)).rgb;
  vec3 two = texture2D(tLayer2, vUv * uScale[1] + fract(uScroll[1] * uTime)).rgb;
  float slant = 1.0 - abs(dot(normalize(vNormalDir), normalize(vToEye)));
  float edge = min(1.0, uFresnel.x + pow(slant, max(uFresnel.y, 0.01)));
  vec3 light = one * two * texture2D(tMask, vUv).rgb * uColor * edge * 2.0;
  gl_FragColor = vec4(light, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
};

/**
 * 盖在整艘船上的一层冰霜：两次取样的立体贴图相乘，再乘边缘明暗和按远近的遮罩。
 * 着色器没有公开；位置按贴着船体的椭球换算、遮罩按离中心的距离取，是从 8 艘船的参数推的。
 */
export const overlayMaterial = (
  { center, reach, color, fresnel, scales, mask, textures }: HullOverlay,
  texture: TextureLookup,
): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      tVolume: { value: texture(textures.volume) },
      tMask: { value: texture(textures.mask) ?? blank('transparency') },
      uCenter: { value: vec(center) },
      uReach: { value: vec(reach) },
      uColor: { value: vec(color) },
      uFresnel: { value: vec(fresnel) },
      uScales: { value: new Vector2(...scales) },
      uFrom: { value: vec(mask.center) },
      uMask: { value: new Vector4(...mask.scale, ...mask.offset) },
    },
    vertexShader: /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
uniform vec3 uCenter, uReach;
varying vec3 vAt, vNormalDir, vToEye;
void main() {
  // 冰贴着船壳，跟着骨骼动，所以用没变形时的位置
  vAt = (position - uCenter) / uReach;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 view = modelViewMatrix * vec4(transformed, 1.0);
  vNormalDir = normalMatrix * objectNormal;
  vToEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: /* glsl */ `
uniform highp sampler3D tVolume;
uniform sampler2D tMask;
uniform vec3 uColor, uFresnel, uFrom;
uniform vec2 uScales;
uniform vec4 uMask;
varying vec3 vAt, vNormalDir, vToEye;
void main() {
  float cover = texture2D(tMask, length(vAt - uFrom) * uMask.xy + uMask.zw).r;
  if (cover < 0.004) discard;
  float facing = abs(dot(normalize(vNormalDir), normalize(vToEye)));
  float edge = uFresnel.z
    + abs(uFresnel.y) * pow(max(1e-4, uFresnel.y < 0.0 ? facing : 1.0 - facing), uFresnel.x);
  float ice = texture(tVolume, vAt * uScales.x).r * texture(tVolume, vAt * uScales.y).a;
  gl_FragColor = vec4(uColor * pow(ice, 2.2) * max(0.0, edge) * cover, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });

/** 航行灯最多往镜头方向挪船体半径的多少 */
export const LIGHT_REACH = 0.01;

/**
 * 航行灯在画面深处的位置：往镜头方向挪灯自己的半径那么远，最多 `reach`，不越过镜头。
 * 和 `lightMaterial` 里的是同一条算式。
 * @param depth 灯离镜头多远
 * @param size 灯在画面上的直径，和 `pixels` 是同一种像素
 */
export const lightDepth = (depth: number, size: number, pixels: number, reach: number): number =>
  Math.max(depth - Math.min((size * 0.5 * depth) / pixels, reach), depth * 0.1);

/** 航行灯：按配方闪烁。平时是最小尺寸，每次闪 0.2 秒：前 0.05 秒升到最大，再落回 */
export const lightMaterial = (time: { value: number }): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { uTime: time, uPixels: { value: 1 }, uDots: { value: 1 }, uReach: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
uniform float uTime, uPixels, uDots, uReach;
attribute vec3 tint;
/** 频率、相位、最小尺寸、最大尺寸 */
attribute vec4 blink;
varying vec3 vTint;
void main() {
  float size = blink.z;
  float level = 0.0;
  if (blink.x > 0.0) {
    float seconds = fract(uTime * blink.x + blink.y) / blink.x;
    level = seconds < 0.05 ? seconds / 0.05 : max(0.0, 1.0 - (seconds - 0.05) / 0.15);
    size = mix(blink.z, blink.w, level);
  }
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  float pixels = size * 0.6 * uPixels / gl_Position.w;
  // 离得再远也看得见：游戏里至少占两三个像素，闪的时候再大一圈（量自游戏截图，着色器没有公开）
  gl_PointSize = max(pixels, mix(4.0, 9.0, level) * uDots);
  // 灯在船体表面上，往镜头方向挪一点，免得被表面切掉一半。按实际距离挪，离得再远也不会透过船体
  float shift = min(gl_PointSize * 0.5 * gl_Position.w / uPixels, uReach);
  vec4 nearer = projectionMatrix * vec4(view.xy, min(view.z + shift, view.z * 0.1), 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
  // 直接用配方的颜色，红灯会偏橙；把色相加深一点，和游戏里一样
  float top = max(max(tint.r, tint.g), max(tint.b, 1e-4));
  vTint = top * pow(tint / top, vec3(1.6)) * 1.5;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vTint;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float glow = pow(max(0.0, 1.0 - r), 2.0) + 0.6 * smoothstep(0.35, 0.0, r);
  gl_FragColor = vec4(vTint * glow, glow);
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
  // 明暗对照游戏录屏：平时就很亮，亮带扫过时再亮七成左右
  float light = noise * lines * (0.5 + 0.4 * scan) * uBoost;
  float alpha = ink * 0.6;
  return vec4(color * light * ink, alpha);
}
`;

/**
 * 击杀标记。一条分三行九列，三行依次是贴图里从小到大的三种图标，代表 1、10、100 次击杀；
 * 每行亮几个就是那一位的数字，最多 999。排列对照游戏截图（洛基级，61 次）。
 * 实心，没有投影效果。颜色很亮，各通道分别截断，所以橙色看上去是浅黄色。
 */
export function killmarkMaterial(
  decal: HullDecal,
  texture: TextureLookup,
  kills: { value: number },
  { boost }: MarkUniforms,
): ShaderMaterial {
  return new ShaderMaterial({
    ...OVER_HULL,
    uniforms: {
      uColor: { value: vec(decal.glow ?? [1, 1, 1]) },
      uKills: kills,
      uBoost: boost,
      tMark: { value: texture(decal.textures.transparency) ?? blank('transparency') },
      uToBox: toBox(decal),
    },
    vertexShader: boxVertex,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uKills, uBoost;
uniform sampler2D tMark;
${BOX_FRAGMENT}
void main() {
  if (outsideBox()) discard;
  vec2 at = boxUv() * vec2(9.0, 1.0);
  // 个位在最下面一行、从贴图的右边往左排；图标本身不翻
  float row = 2.0 - min(floor(at.y * 3.0), 2.0);
  float digit = mod(floor(uKills / pow(10.0, row) + 0.001), 10.0);
  if (8.0 - floor(at.x) >= digit) discard;
  float ink = textureGrad(tMark, vec2(fract(at.x), (row + fract(at.y * 3.0)) / 3.0), dFdx(at), dFdy(at)).r;
  gl_FragColor = vec4(min(uColor * 7.0 * uBoost, vec3(1.0)) * ink, ink);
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
