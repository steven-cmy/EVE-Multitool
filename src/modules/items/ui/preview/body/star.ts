/**
 * 恒星各层的画法。参数和贴图是客户端的，着色器没有公开，这里按参数的名称和贴图的内容自己写，不会和游戏里一模一样。
 * 距离按恒星半径算：网格里半径是 0.5。
 */
import {
  Color,
  FrontSide,
  type ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  type Vector3,
  type Vector4,
} from 'three';
import type { BodyLayer } from './bodyApi';
import { four, layerMaterial, type LayerContext, rampGain } from './shading';
import { beforeToneMapping } from './tones';

type Draw = (layer: BodyLayer, context: LayerContext) => ShaderMaterial;

/** 立体贴图亮度 → 以平均值为 0、起伏为 1 的数；各恒星用的贴图深浅差很多 */
const STANDARD = /* glsl */ `
uniform vec2 uLevel;
float standard(float value) { return clamp((value - uLevel.x) / uLevel.y, -2.0, 3.0); }
`;
const levelOf = (path: string | undefined, { levels }: LayerContext) => {
  const { mean, spread } = levels(path);
  return new Vector2(mean[3], spread[3]);
};

/** 没有量过颜色的恒星：从颜色条里取三处，提到差不多亮 */
const rampTone = (path: string | undefined, { sample }: LayerContext): Vector3[] => {
  const picked = [0.45, 0.65, 0.92].map((at) => sample(path, at));
  const top = Math.max(0.05, ...picked[1]!);
  return picked.map((color) =>
    beforeToneMapping(
      new Color().setRGB(
        ...(color.map((v) => Math.min(1, (v * 0.8) / top)) as [number, number, number]),
        SRGBColorSpace,
      ),
    ),
  );
};
const tonesOf = (layer: BodyLayer, context: LayerContext): Vector3[] =>
  context.tone?.surface.map((hex) => beforeToneMapping(new Color(hex))) ??
  rampTone(layer.maps.ColorRampMap, context);

/** 表面：大块的暗斑、碎的团和细亮纹，慢慢翻动 */
const surface: Draw = (layer, context) => {
  const { params, maps } = layer;
  return layerMaterial(
    layer,
    context,
    {
      tWaves: context.texture(maps.WavesMap),
      uTone: tonesOf(layer, context),
      uWaveLevel: levelOf(maps.WavesMap, context),
      uWaves: four(params.WavesMapTiling, [4, 3, 0.0084, 0]),
    },
    /* glsl */ `
uniform sampler3D tWaves;
uniform vec3 uTone[3];
uniform vec2 uWaveLevel;
uniform vec4 uWaves;
uniform float uGlare;
vec3 corner(vec3 cell) {
  cell = vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)),
    dot(cell, vec3(113.5, 271.9, 124.6)));
  return fract(sin(cell) * 43758.5453) * 2.0 - 1.0;
}
/** 梯度噪声，约 -0.7 到 0.7 */
float noise(vec3 at) {
  vec3 cell = floor(at), f = fract(at), t = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 near = vec4(dot(corner(cell), f), dot(corner(cell + vec3(1, 0, 0)), f - vec3(1, 0, 0)),
    dot(corner(cell + vec3(0, 1, 0)), f - vec3(0, 1, 0)),
    dot(corner(cell + vec3(1, 1, 0)), f - vec3(1, 1, 0)));
  vec4 far = vec4(dot(corner(cell + vec3(0, 0, 1)), f - vec3(0, 0, 1)),
    dot(corner(cell + vec3(1, 0, 1)), f - vec3(1, 0, 1)),
    dot(corner(cell + vec3(0, 1, 1)), f - vec3(0, 1, 1)),
    dot(corner(cell + vec3(1)), f - vec3(1)));
  vec4 deep = mix(near, far, t.z);
  vec2 row = mix(deep.xy, deep.zw, t.y);
  return mix(row.x, row.y, t.x);
}
void main() {
  vec3 dir = normalize(vDir);
  float turn = uTime * 0.02;
  // 先把位置揉一下，团块才不是圆的
  vec3 bent = dir + 0.05 * vec3(noise(dir * 9.0 + turn), noise(dir * 9.0 + 31.0 - turn), noise(dir * 9.0 + 67.0));
  float patches = noise(bent * 8.0 - turn) + 0.6 * noise(bent * 17.0 + turn * 2.0);
  float grains = noise(bent * 45.0 + turn * 4.0) + 0.8 * noise(dir * 110.0 - turn * 6.0);
  float waves = (texture(tWaves, dir * uWaves.y * 0.45 + uTime * uWaves.z).a - uWaveLevel.x)
    / uWaveLevel.y;
  // 平时是 0，暗斑到 -1，亮纹 1 以上
  float level = patches * 1.7 + grains * 0.9;
  vec3 color = level < 0.0
    ? mix(uTone[1], uTone[0], min(1.4, -level * 1.4))
    : mix(uTone[1], uTone[2], min(1.5, level));
  // 细碎的亮点，一片一片地出现
  float sparks = smoothstep(0.25, 0.85, grains) * smoothstep(-0.8, 1.2, waves + patches);
  color += uTone[2] * sparks * 2.2;
  gl_FragColor = vec4(mix(color, normalize(uTone[2]) + 1.5, uGlare * uGlare * uGlare), 1.0);
}`,
    { side: FrontSide },
  );
};

/** 边缘的光比亮纹还亮，也更白（量自 Jita 太阳的录像） */
const rimOf = (bright: Vector3): Vector3 => {
  const top = Math.max(bright.x, bright.y, bright.z);
  return bright
    .clone()
    .multiplyScalar(2.4 / top)
    .addScalar(0.15);
};

/** 日冕：边缘一圈又窄又亮的光，外面是随立体噪声起伏的光刺。画在比恒星大一圈的球上 */
const corona: Draw = (layer, context) => {
  const { params, maps } = layer;
  return layerMaterial(
    layer,
    context,
    {
      tVolume: context.texture(maps.VolumeMap),
      uRim: rimOf(tonesOf(layer, context)[2]!),
      uLevel: levelOf(maps.VolumeMap, context),
      uSize: params.Scale?.[0] ?? 1.1,
      uSpeed: params.NoiseParams?.[2] ?? 0.01,
    },
    /* glsl */ `
uniform sampler3D tVolume;
uniform vec3 uRim;
uniform float uSize, uSpeed;
${STANDARD}
void main() {
  // 视线离球心最近的一点
  vec3 ray = normalize(vWorld - cameraPosition);
  vec3 near = cameraPosition - ray * dot(cameraPosition, ray);
  float r = length(near) * 2.0;
  vec3 dir = normalize(near);
  float away = clamp((r - 1.0) / (uSize - 1.0), 0.0, 1.0);
  // 往里很快变暗，盘面中间照旧看得到表面
  float rim = r < 1.0 ? pow(r, 260.0) : exp(-(r - 1.0) * 110.0);
  vec3 at = dir * (1.1 - away * 0.12);
  float wide = standard(texture(tVolume, at * 0.9 + vec3(0.0, uTime * uSpeed, 0.0)).a);
  float thin = standard(texture(tVolume, at * 3.1 - uTime * uSpeed * 0.7).a);
  float spikes = smoothstep(-0.3, 1.8, wide * 0.6 + thin * 0.7);
  float level = rim * (0.45 + spikes * 0.8)
    + (r < 1.0 ? 0.0 : spikes * pow(1.0 - away, 4.0) * 0.26);
  gl_FragColor = vec4(uRim * level, 1.0);
}`,
    { side: FrontSide },
  );
};

/** 日珥：弧形的面片，两层流动的纹理相乘 */
const whisps: Draw = (layer, context) => {
  const { params, maps } = layer;
  return layerMaterial(
    layer,
    context,
    {
      tRamp: context.texture(maps.ColorRampMap),
      tFirst: context.texture(maps.DiffuseMap1),
      tSecond: context.texture(maps.DiffuseMap2),
      tMask: context.texture(maps.MaskMap),
      uFirst: four(params.TextureTransform1, [0, 0, 1, 1]),
      uSecond: four(params.TextureTransform2, [0, 0, 1, 1]),
      uScroll1: four(params.TextureScroll1),
      uScroll2: four(params.TextureScroll2),
      uHeat: params.Temperature?.[0] ?? 1,
      // 有的恒星在外面套着整圈的细丝，客户端里调得很暗
      uPower:
        (layer.geometry.includes('whispset') ? 6 : 1) *
        Math.min(1, (params.Brightness?.[0] ?? 1.5) / 1.5),
      uGain: rampGain(context.levels(maps.ColorRampMap)),
    },
    /* glsl */ `
uniform sampler2D tRamp, tFirst, tSecond, tMask;
uniform vec4 uFirst, uSecond, uScroll1, uScroll2;
uniform float uHeat, uGain, uPower;
void main() {
  float first = texture2D(tFirst, vUv * uFirst.zw + uFirst.xy + fract(uScroll1.xy * uTime)).r;
  float second = texture2D(tSecond, vUv * uSecond.zw + uSecond.xy + fract(uScroll2.xy * uTime)).r;
  float level = first * second * texture2D(tMask, vUv).r;
  // 面片侧对镜头时变淡，看不出是平的
  float facing = abs(dot(normalize(vNormalDir), normalize(cameraPosition - vWorld)));
  vec3 color = texture2D(tRamp, vec2(clamp(level * uHeat, 0.02, 0.98), 0.5)).rgb;
  gl_FragColor = vec4(color * color * uGain * level * smoothstep(0.0, 0.35, facing) * uPower, 1.0);
}`,
  );
};

/** 面片在恒星中间：离中心多远，从镜头看正好盖住盘面的边是 1 */
const LIMB = /* glsl */ `
float limb() {
  float far = length(cameraPosition);
  return length(vWorld) * 2.0 * sqrt(max(0.05, 1.0 - 0.25 / (far * far)));
}
`;

/** 往外射的光线：正对镜头的圆锥，贴图坐标是角度和离中心的远近 */
const beams: Draw = (layer, context) => {
  const { params, maps } = layer;
  return layerMaterial(
    layer,
    context,
    {
      tRamp: context.texture(maps.ColorRampMap),
      tVolume: context.texture(maps.VolumeMap),
      uGain: rampGain(context.levels(maps.ColorRampMap)),
      uLevel: levelOf(maps.VolumeMap, context),
      uSpeed: params.NoiseParams?.[2] ?? 0.0088,
    },
    /* glsl */ `
uniform sampler2D tRamp;
uniform sampler3D tVolume;
uniform float uGain, uSpeed;
${STANDARD}
${LIMB}
void main() {
  float r = length(vDir.xy) / 0.54;
  vec2 dir = normalize(vDir.xy);
  float turn = uTime * uSpeed;
  float wide = standard(texture(tVolume, vec3(dir * 0.35, turn - r * 0.12)).a);
  float thin = standard(texture(tVolume, vec3(dir * 1.3, 0.4 - turn * 1.3 - r * 0.06)).a);
  float ray = smoothstep(-1.6, 2.6, wide + thin * 0.8);
  // 从盘面的边开始；各恒星这一层的大小不一样
  float level = smoothstep(0.97, 1.02, limb()) * ray * pow(1.0 - clamp(r, 0.0, 1.0), 2.4);
  vec3 color = texture2D(tRamp, vec2(clamp(0.6 - r * 0.5, 0.02, 0.98), 0.5)).rgb;
  gl_FragColor = vec4(color * color * uGain * level * 0.9, 1.0);
}`,
  );
};

/** 恒星周围的光晕；面片由 BodyScene 放大到 `HALO` 倍恒星直径 */
export const HALO = 7;
const halo: Draw = (layer, context) =>
  layerMaterial(
    layer,
    context,
    {
      tRamp: context.texture(layer.maps.ColorRampMap),
      uGain: rampGain(context.levels(layer.maps.ColorRampMap)),
    },
    /* glsl */ `
uniform sampler2D tRamp;
uniform float uGain;
${LIMB}
void main() {
  // 盘面上不加，那里看得清表面
  float r = limb();
  float fade = 1.0 - smoothstep(0.1, 1.0, length(vUv - 0.5) * 2.0);
  float level = smoothstep(0.97, 1.0, r) * fade * fade * 0.05 / (r * r);
  vec3 color = texture2D(tRamp, vec2(0.42, 0.5)).rgb;
  gl_FragColor = vec4(color * color * uGain * level, 1.0);
}`,
  );

/** 有的颜色写到几百，是配合客户端的曝光用的，这里压到不会一片白 */
const BRIGHTEST = 1.6;
const calm = (values: number[] | undefined): Vector4 => {
  const color = four(values, [1, 1, 1, 1]);
  const top = Math.max(color.x, color.y, color.z);
  return top > BRIGHTEST ? color.multiplyScalar(BRIGHTEST / top) : color;
};

/** 客户端通用的特效着色器：两层贴图相乘，再乘遮罩、颜色和边缘的明暗 */
const layered: Draw = (layer, context) => {
  const { params, maps, options } = layer;
  const single = options.DIFFUSE_MAP_COUNT === 'ONE';
  const sky = (path: string | undefined) => context.texture(path, 'white');
  return layerMaterial(
    layer,
    context,
    {
      tFirst: sky(maps.DiffuseMap1),
      tSecond: sky(single ? undefined : maps.DiffuseMap2),
      tMask: sky(maps.MaskMap),
      uFirst: four(params.TextureTransform1, [0, 0, 1, 1]),
      uSecond: four(params.TextureTransform2, [0, 0, 1, 1]),
      uMask: four(options.MASK_TRANSFORM === 'ON' ? params.MaskTransform : undefined, [0, 0, 1, 1]),
      uScroll1: four(params.TextureScroll1),
      uScroll2: four(params.TextureScroll2),
      uScroll3: four(params.MaskScroll),
      uColor: calm(params.DiffuseColor),
      uFresnel: four(params.FresnelFactors, [0, 1, 0, 0]),
      uOver: layer.blend !== 'add',
    },
    /* glsl */ `
uniform sampler2D tFirst, tSecond, tMask;
uniform vec4 uFirst, uSecond, uMask, uScroll1, uScroll2, uScroll3, uColor, uFresnel;
uniform bool uOver;
vec3 read(sampler2D map, vec4 at, vec4 scroll) {
  return texture2D(map, vUv * at.zw + at.xy + fract(scroll.xy * uTime) + scroll.zw).rgb;
}
void main() {
  float facing = abs(dot(normalize(vNormalDir), normalize(cameraPosition - vWorld)));
  float edge = abs(uFresnel.y)
    * pow(max(1e-4, uFresnel.y < 0.0 ? facing : 1.0 - facing), abs(uFresnel.x));
  vec3 ink = read(tFirst, uFirst, uScroll1) * read(tSecond, uSecond, uScroll2);
  vec3 color = ink * ink * uColor.rgb;
  vec3 mask = texture2D(tMask, clamp(vUv, 0.004, 0.996) * uMask.zw + uMask.xy + uScroll3.zw).rgb;
  if (uOver) gl_FragColor = vec4(color, clamp(max(mask.r, max(mask.g, mask.b)) * edge, 0.0, 1.0));
  else gl_FragColor = vec4(color * mask * edge, 1.0);
}`,
  );
};

/** 一张贴图乘一种颜色 */
const tinted: Draw = (layer, context) => {
  const { params, maps } = layer;
  return layerMaterial(
    layer,
    context,
    {
      tMap: context.texture(maps.DiffuseMap, 'white'),
      uColor: calm(params.DiffuseColor),
      uMove: four(params.TextureTranslation),
      uScale: four(params.TextureScaling, [1, 1, 1, 1]),
      uBrightness: params.Brightness?.[0] ?? 1,
      uOver: layer.blend !== 'add',
    },
    /* glsl */ `
uniform sampler2D tMap;
uniform vec4 uColor, uMove, uScale;
uniform float uBrightness;
uniform bool uOver;
void main() {
  // 边上不能绕回另一头，否则有一圈细线
  vec4 ink = texture2D(tMap, clamp(vUv, 0.004, 0.996) * uScale.xy + uMove.xy);
  gl_FragColor = vec4(ink.rgb * ink.rgb * uColor.rgb * uBrightness, uOver ? ink.a * uColor.a : 1.0);
}`,
  );
};

export const STAR_SHADERS: Record<string, Draw> = {
  sunsurface: surface,
  suncorona: corona,
  sunwhisps: whisps,
  suntexturedflare: beams,
  sunflare: halo,
  ubershader: layered,
  texturecolor: tinted,
};
