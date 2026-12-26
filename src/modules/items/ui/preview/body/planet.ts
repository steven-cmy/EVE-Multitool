/**
 * 行星和卫星各层的着色器。贴图、颜色和参数来自客户端的配方，地形是这颗天体自己的两张高度图；
 * 着色器没有公开，这里按参数的名称和贴图的内容自己写，和游戏里不会完全一样。
 */
import { BackSide, FrontSide, type ShaderMaterial, Vector3 } from 'three';
import type { BodyLayer } from './bodyApi';
import { four, type LayerContext, layerMaterial } from './shading';

/** 光从哪边来；预览里固定，转到背面能看到夜晚 */
export const SUN = new Vector3(-0.72, 0.28, 0.63).normalize();

export interface PlanetContext extends LayerContext {
  /** 高度图，主要的和次要的 */
  heights: (string | undefined)[];
  /** 错开第二张高度图，让用同一张图的天体不一样 */
  seed: number;
  /** 有人居住的才有城市灯光 */
  populated: boolean;
}

const COMMON = /* glsl */ `
uniform vec3 uSunDir;
const float PI = 3.14159265;
vec3 ink(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
/** 展开图在两极挤成一团，换成从上往下投 */
float capShare(vec3 dir) { return smoothstep(0.68, 0.9, abs(dir.y)); }
vec4 wrap(sampler2D map, vec2 at, vec3 dir, vec2 tile, vec2 move) {
  vec4 belt = texture2D(map, at * tile + move);
  vec4 cap = texture2D(map, dir.xz * 0.35 * tile.y + 0.5 + move);
  return mix(belt, cap, capShare(dir));
}
vec4 mean(sampler2D map) { return textureLod(map, vec2(0.5), 20.0); }
/** 光照贴图：横向是受光的角度，纵向从边缘到正面 */
vec3 sunlight(sampler2D light, float toSun, float facing) {
  return ink(texture2D(light, vec2(clamp(toSun * 0.5 + 0.5, 0.01, 0.99), clamp(facing, 0.01, 0.99))).rgb);
}
`;

const HEIGHT = /* glsl */ `
uniform sampler2D tHeight1, tHeight2;
uniform float uSeed, uOwnUv;
/** 和整张图的平均值差多少；各张图深浅差很多 */
float rise(sampler2D map, float value) {
  float usual = mean(map).r;
  return (value - usual) / max(0.06, usual * 0.45);
}
float heightAt(vec2 at, vec2 cap, float share, float blur) {
  // 碎石有自己的贴图坐标，不用管两极
  if (uOwnUv > 0.5) share = 0.0;
  float first = mix(texture2D(tHeight1, at, blur).r, texture2D(tHeight1, cap + 0.5, blur).r, share);
  vec2 off = vec2(uSeed, 0.0);
  float second = mix(texture2D(tHeight2, at + off, blur).r, texture2D(tHeight2, cap + 0.5 + off, blur).r, share);
  return rise(tHeight1, first) * 0.85 + rise(tHeight2, second) * 0.35;
}
/** 高度变化最快的方向和快慢 */
vec3 slope(vec3 dir, float share, float here) {
  // 高度只有 256 档，按原图算会出现一圈圈台阶，用缩小的那几级
  const float E = 0.0015, B = 1.0;
  vec2 cap = dir.xz * 0.35;
  vec2 belt = vec2(
    heightAt(vUv + vec2(E, 0.0), cap, 0.0, B) - heightAt(vUv - vec2(E, 0.0), cap, 0.0, B),
    heightAt(vUv + vec2(0.0, E), cap, 0.0, B) - heightAt(vUv - vec2(0.0, E), cap, 0.0, B)) / (2.0 * E);
  vec2 top = vec2(
    heightAt(vUv, cap + vec2(E, 0.0), 1.0, B) - heightAt(vUv, cap - vec2(E, 0.0), 1.0, B),
    heightAt(vUv, cap + vec2(0.0, E), 1.0, B) - heightAt(vUv, cap - vec2(0.0, E), 1.0, B)) / (2.0 * E);
  // 贴图坐标在球面上朝哪边走
  vec3 px = dFdx(vWorld), py = dFdy(vWorld);
  vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  vec3 n = normalize(vNormalDir);
  vec3 r1 = cross(py, n), r2 = cross(n, px);
  float det = dot(px, r1);
  vec3 toU = (ux.x * r1 + uy.x * r2) / det, toV = (ux.y * r1 + uy.y * r2) / det;
  vec3 onBelt = belt.x * toU + belt.y * toV;
  vec3 onTop = vec3(top.x, 0.0, top.y) * 0.35;
  return mix(onBelt, onTop, share);
}
`;

/** 地表：先定颜色，再按光照贴图打光 */
const surface = (paint: string, bump: number): string => `${COMMON}${HEIGHT}
uniform sampler2D tFill, tLight, tHue, tExtra, tExtra2, tExtra3;
uniform vec4 uLow, uMid, uHigh, uAlt, uWater, uShallow, uCity;
uniform vec4 uCover, uDetail, uGloss, uClouds, uCloudColor, uFlash;
uniform float uHasLight;
void main() {
  vec3 dir = normalize(vDir);
  float share = uOwnUv > 0.5 ? 0.0 : capShare(dir);
  vec3 flatNormal = normalize(vNormalDir);
  vec3 toEye = normalize(cameraPosition - vWorld);
  float high = heightAt(vUv, dir.xz * 0.35, share, 0.0);
  float level = clamp(0.5 + high * 0.22, 0.0, 1.0);
  float rough = 1.0;
  vec3 color = vec3(0.0), glow = vec3(0.0);
  float gloss = 0.0;
  ${paint}
  vec3 tilt = slope(dir, share, high) * float(${bump}) * rough;
  tilt -= flatNormal * dot(tilt, flatNormal);
  float facing = max(0.0, dot(flatNormal, toEye));
  // 边缘的贴图挤在一起，起伏会变成噪点
  tilt *= smoothstep(0.05, 0.45, facing);
  vec3 normal = normalize(flatNormal - tilt / max(1.0, length(tilt) * 1.2));
  float toSun = dot(normal, uSunDir);
  float day = smoothstep(-0.05, 0.15, dot(flatNormal, uSunDir));
  vec3 light = mix(vec3(max(0.0, toSun)), sunlight(tLight, toSun, facing) * (0.35 + 0.65 * max(0.0, toSun)), uHasLight) * day;
  vec3 shine = vec3(pow(max(0.0, dot(normal, normalize(uSunDir + toEye))), 60.0)) * gloss * light;
  vec3 haze = sunlight(tHue, dot(flatNormal, uSunDir), facing) * uHasLight;
  float night = 1.0 - smoothstep(-0.12, 0.1, dot(flatNormal, uSunDir));
  gl_FragColor = vec4(color * light * 0.95 + shine + haze * 0.6 + glow * mix(1.0, night, uCity.a), 1.0);
}`;

/** 细节图的一个通道，平均是 1 */
const GRAIN = /* glsl */ `
  vec2 tiles = max(vec2(1.0), floor(vec2(uDetail.x) + 0.5));
  vec4 grain = wrap(tFill, vUv, dir, tiles, vec2(0.0)) / max(mean(tFill), 0.04);
  grain = mix(vec4(1.0), min(grain, 2.5), 0.75);
`;
const LAND = /* glsl */ `
  ${GRAIN}
  float warm = 1.0 - smoothstep(0.1, 0.55, abs(dir.y + (level - 0.5) * 0.3));
  vec3 plain = mix(ink(uMid.rgb) * grain.r, ink(uLow.rgb) * grain.g, smoothstep(0.62, 0.35, level));
  plain = mix(plain, ink(uAlt.rgb) * grain.a, warm * 0.6);
  color = mix(plain, ink(uHigh.rgb) * grain.b, smoothstep(0.55, 0.9, level));
`;
const RAMP = /* glsl */ `
  color = mix(ink(uLow.rgb), ink(uMid.rgb), smoothstep(-1.3, 0.1, high));
  color = mix(color, ink(uHigh.rgb), smoothstep(0.1, 2.2, high));
`;

const PAINT = {
  earth: `${LAND}
  float shore = max(0.015, fwidth(level));
  float sea = uCover.x > 0.05 ? 1.0 - smoothstep(-shore, shore, level - uCover.x) : 0.0;
  vec3 water = mix(ink(uShallow.rgb), ink(uWater.rgb), smoothstep(0.0, 0.12, uCover.x - level));
  color = mix(color, water, sea);
  rough = 1.0 - sea;
  gloss = sea * 0.5;
  float town = texture2D(tExtra2, vUv).r * (1.0 - sea) * (1.0 - share);
  vec3 lamps = pow(texture2D(tExtra, vUv * vec2(4.0, 2.0)).rgb, vec3(1.4));
  glow = lamps * ink(uCity.rgb) * town * 6.0;`,
  ocean: `
  color = mix(ink(uWater.rgb), ink(uShallow.rgb), smoothstep(0.55, 1.0, level) * 0.6);
  color += ink(uWater.rgb) * high * 0.1;
  rough = 0.1;
  gloss = 0.25;
  float veil = wrap(tExtra, vUv, dir, vec2(1.0), vec2(uTime * 0.0004, 0.0)).r;
  float over = clamp(veil * uClouds.y * 1.6, 0.0, 1.0);
  color = mix(color, ink(uCloudColor.rgb), over);
  gloss *= 1.0 - over;`,
  ice: `${RAMP}${GRAIN}
  color *= mix(vec3(1.0), ink(texture2D(tExtra, vUv).rgb) * 3.0, 0.5);
  color *= 0.45 + 0.55 * mix(grain.r, grain.g, 0.5);
  gloss = 0.25 * clamp(uGloss.x, 0.0, 1.0);`,
  lava: `${RAMP}${GRAIN}
  color = color * grain.r * 2.0;
  float noise = clamp(grain.r - 0.6, 0.0, 1.4);
  float crack = 1.0 - smoothstep(-1.5, -0.35, high + noise * 0.5);
  crack *= mix(1.0, 0.12, uOwnUv);
  vec3 hot = uCity.rgb / max(1.0, max(uCity.r, max(uCity.g, uCity.b)));
  vec3 warmth = uAlt.rgb / max(1.0, max(uAlt.r, max(uAlt.g, uAlt.b)));
  float beat = 0.85 + 0.15 * sin(uTime * 0.6 + high * 6.0);
  glow = (mix(warmth, hot, crack) * crack * crack * 1.7 + warmth * wrap(tFill, vUv, dir, tiles, vec2(0.0)).a * 1.5) * beat;`,
  moon: `${GRAIN}
  color = mix(ink(uHigh.rgb), ink(uMid.rgb), smoothstep(-1.4, 0.1, high));
  color = mix(color, ink(uLow.rgb), smoothstep(0.0, 1.8, high));
  color *= mix(1.0, dot(grain.rgb, vec3(0.333)), 0.7) * 0.8;`,
  storm: `
  vec2 drift = vec2(uTime * 0.0005, 0.0);
  float thick = wrap(tExtra, vUv, dir, vec2(1.0), drift).r;
  float mask = wrap(tExtra2, vUv, dir, vec2(2.0, 1.0), -drift).r;
  color = ink(uMid.rgb) * (0.6 + 2.2 * thick + 1.2 * mask + high * 0.15);
  rough = 0.35;
  float when = pow(max(0.0, sin(uTime * 1.7 + floor(vUv.x * 5.0) * 2.4) * sin(uTime * 0.63 + floor(vUv.y * 3.0) * 4.1)), 12.0);
  glow = texture2D(tExtra3, vUv * vec2(2.0, 1.0)).rgb * (uFlash.rgb + 0.15) * (0.25 + 5.0 * when) * (1.0 - share);`,
};

const GAS = /* glsl */ `${COMMON}
uniform sampler2D tHeight1, tSwirl, tNoise;
uniform vec4 uA, uB, uC, uCap, uSwirl, uWind, uFuzzy;
uniform float uSeed;
void main() {
  vec3 dir = normalize(vDir);
  vec3 n = normalize(vNormalDir), toEye = normalize(cameraPosition - vWorld);
  float move = uTime * uWind.x;
  vec2 push = texture2D(tSwirl, vUv * vec2(2.0, 1.0) + vec2(move + uSeed, 0.0)).rg - 0.5;
  float away = 1.0 - smoothstep(0.75, 0.97, abs(dir.y));
  vec2 at = vUv + push * uSwirl.x * vec2(0.6, 0.9) * away;
  vec4 share = texture2D(tHeight1, at + vec2(move, 0.0));
  float noise = texture2D(tNoise, at * vec2(4.0, 2.0) + push * 0.1).r;
  vec3 color = ink(uA.rgb) * share.r + ink(uB.rgb) * share.g + ink(uC.rgb) * share.b;
  color *= mix(1.0, 0.55 + noise * 1.6, 0.4 * away);
  color = mix(ink(uCap.rgb) * 1.2, color, away);
  float facing = max(0.0, dot(n, toEye)), toSun = dot(n, uSunDir);
  float light = smoothstep(-0.12, 1.0, toSun);
  // 边缘发虚：厚厚的气，颜色变浅再暗下去
  float edge = pow(1.0 - facing, max(1.5, uFuzzy.x));
  color = mix(color, color * 1.4 + 0.05 * ink(uB.rgb), edge);
  gl_FragColor = vec4(color * light * 0.95, 1.0);
}`;

const CLOUDS = /* glsl */ `${COMMON}
uniform sampler2D tClouds, tCap, tLight;
uniform vec4 uTint, uFactors;
uniform float uAdds;
void main() {
  vec3 dir = normalize(vDir);
  vec2 drift = vec2(uTime * 0.0006, 0.0);
  float belt = texture2D(tClouds, vUv + drift).r;
  float cap = texture2D(tCap, dir.xz * 0.5 + 0.5).r;
  float thick = mix(belt, cap, smoothstep(0.72, 0.92, abs(dir.y)));
  float alpha = 1.0 - exp(-thick * uFactors.y * 2.6);
  vec3 n = normalize(vNormalDir), toEye = normalize(cameraPosition - vWorld);
  float toSun = dot(n, uSunDir), facing = max(0.0, dot(n, toEye));
  vec3 light = sunlight(tLight, toSun, facing) * (0.3 + 0.7 * max(0.0, toSun));
  gl_FragColor = vec4(ink(uTint.rgb) * light * 0.85, alpha * smoothstep(0.0, 0.25, facing));
  // 叠加的（等离子行星）没有透明度，直接乘进去
  if (uAdds > 0.5) gl_FragColor.rgb *= gl_FragColor.a * 0.6;
}`;

/** 大气：看着球外面的一圈，越靠近地面越亮，只有白天那边有 */
const AIR = /* glsl */ `${COMMON}
uniform vec4 uTint;
uniform sampler2D tHue;
uniform float uTop, uHasHue;
void main() {
  vec3 ray = normalize(vWorld - cameraPosition);
  vec3 near = cameraPosition - ray * dot(cameraPosition, ray);
  float over = (length(near) - 1.0) / (uTop - 1.0);
  if (over >= 1.0) discard;
  float glow = over < 0.0 ? 0.0 : pow(1.0 - over, 2.5);
  float toSun = dot(normalize(near), uSunDir);
  // 颜色贴图很浓，按平方换算会蓝得过头
  vec3 tint = mix(vec3(0.6), texture2D(tHue, vec2(0.92, 0.02)).rgb * 0.8, uHasHue) * ink(uTint.rgb);
  gl_FragColor = vec4(tint * glow * smoothstep(-0.25, 0.6, toSun), 0.0);
}`;

const RINGS = /* glsl */ `${COMMON}
uniform sampler2D tRings, tNoise;
uniform vec4 uFactors, uTint, uAlpha;
void main() {
  float far = length(vWorld.xz);
  // 从里到外的范围，单位是行星的半径
  float at = (far - 1.0 - uFactors.w) / max(0.1, uFactors.x - 1.0 - uFactors.w);
  if (at < 0.0 || at > 1.0 || far < 1.02) discard;
  vec4 band = texture2D(tRings, vec2(at, 0.5));
  float angle = atan(vWorld.z, vWorld.x) / (2.0 * PI);
  float grit = textureLod(tNoise, vec2(at * 6.0, angle * 12.0), 0.0).r;
  // 行星的影子
  float along = dot(vWorld, uSunDir);
  float miss = length(vWorld - uSunDir * along);
  float shade = along < 0.0 ? smoothstep(0.985, 1.03, miss) : 1.0;
  float edge = smoothstep(0.0, 0.04, at) * smoothstep(1.0, 0.96, at);
  gl_FragColor = vec4(
    ink(band.rgb) * ink(uTint.rgb) * (0.75 + 0.5 * grit) * 2.0 * (0.03 + 0.97 * shade),
    band.a * clamp(uAlpha.x * 1.6, 0.0, 1.0) * edge);
}`;

type Kind = keyof typeof PAINT;
type Shader = (layer: BodyLayer, context: PlanetContext) => ShaderMaterial;

/** 三档颜色在各配方里的参数名，从低处到高处 */
const COLORS: Record<Kind, [low: string, mid: string, high: string, alt?: string]> = {
  earth: ['VegetationTint', 'FillTint', 'mountainTint', 'EquatorTint'],
  ocean: ['WaterColor', 'WaterColor', 'shallowWaterColor'],
  ice: ['IceRampColorLow', 'IceRampColorMiddle', 'IceRampColorHigh'],
  lava: ['Low', 'Mid', 'High', 'LavaColor2'],
  moon: ['Ramp1', 'Ramp2', 'Ramp3'],
  storm: ['CloudsColor', 'PlanetColor', 'PlanetColor'],
};
const BUMP: Record<Kind, number> = {
  earth: 0.012,
  ocean: 0.004,
  ice: 0.016,
  lava: 0.016,
  moon: 0.022,
  storm: 0.012,
};
/** 细节铺几遍；写在别的参数里的 */
const TILES: Record<Kind, string> = {
  earth: 'DetailFactors',
  ocean: 'DetailFactors',
  ice: 'IceDetail',
  lava: 'DetailFactors',
  moon: 'DetailsTiling',
  storm: 'DetailFactors',
};

const ground =
  (kind: Kind): Shader =>
  (layer, context) => {
    const { params, maps } = layer;
    const { texture, heights, seed } = context;
    const [low, mid, high, alt] = COLORS[kind].map((key) => four(key ? params[key] : undefined));
    const extra = {
      earth: [context.populated ? maps.CityLight : undefined, maps.CityDistributionMask],
      ocean: [maps.CloudsTexture],
      ice: [maps.ColorizeMap],
      lava: [],
      moon: [],
      storm: [maps.CloudsTexture, maps.MaskMap, maps.LightningMap],
    }[kind];
    // 地球那类的灯光只在夜里亮，岩浆一直亮
    const city = four(params[kind === 'lava' ? 'LavaColor1' : 'CityLightColor']);
    city.w = kind === 'earth' ? 1 : 0;
    const tiles = four(params[TILES[kind]], [2]);
    if (kind === 'ice') tiles.x = 2;
    return layerMaterial(
      layer,
      context,
      {
        uSunDir: SUN,
        tHeight1: texture(maps.NormalHeight1 ?? heights[0]),
        tHeight2: texture(maps.NormalHeight2 ?? heights[1] ?? heights[0]),
        uSeed: seed,
        uOwnUv: maps.NormalHeight1 ? 1 : 0,
        tFill: texture(maps.FillTexture ?? maps.DetailTexture, 'white'),
        tLight: texture(maps.GroundScattering1, 'white'),
        tHue: texture(maps.GroundScattering2),
        uHasLight: maps.GroundScattering1 && !/global\//.test(maps.GroundScattering1) ? 1 : 0,
        tExtra: texture(extra[0]),
        tExtra2: texture(extra[1]),
        tExtra3: texture(extra[2]),
        uLow: low,
        uMid: mid,
        uHigh: high,
        uAlt: alt ?? four(undefined),
        uWater: four(params.WaterColor),
        uShallow: four(params.shallowWaterColor),
        uCity: city,
        // 沙暴行星也有这个参数，但没有水
        uCover: four(params.WaterColor && params.CoverageFactors),
        uDetail: tiles,
        uGloss: four(params.IceSpecular),
        uClouds: four(params.CloudsFactors),
        uCloudColor: four(params.CloudsColor),
        uFlash: four(params.LightningColor),
      },
      surface(PAINT[kind], BUMP[kind]),
      { side: FrontSide },
    );
  };

const gas: Shader = (layer, context) => {
  const { params, maps } = layer;
  const { texture, heights, seed } = context;
  return layerMaterial(
    layer,
    context,
    {
      uSunDir: SUN,
      tHeight1: texture(heights[0] ?? maps.HeightMap),
      tSwirl: texture(maps.DistortionMap),
      tNoise: texture(maps.NoiseMap),
      uA: four(params.ringColor1),
      uB: four(params.ringColor2),
      uC: four(params.ringColor3),
      uCap: four(params.CapColor),
      uSwirl: four(params.DistoFactors),
      uWind: four(params.BandingSpeed),
      uFuzzy: four(params.FuzzyEdges, [4]),
      uSeed: seed,
    },
    GAS,
    { side: FrontSide },
  );
};

const clouds: Shader = (layer, context) => {
  const { params, maps } = layer;
  return layerMaterial(
    layer,
    context,
    {
      uSunDir: SUN,
      uAdds: layer.blend === 'add' ? 1 : 0,
      tClouds: context.texture(maps.CloudsTexture),
      tCap: context.texture(maps.CloudCapTexture),
      tLight: context.texture(maps.GroundScattering1, 'white'),
      uTint: four(params.CloudsColor),
      uFactors: four(params.CloudsFactors),
    },
    CLOUDS,
    { side: FrontSide },
  );
};

const rings: Shader = (layer, context) => {
  const { params, maps } = layer;
  return layerMaterial(
    { blend: 'over' },
    context,
    {
      uSunDir: SUN,
      tRings: context.texture(maps.RingsTexture),
      tNoise: context.texture(maps.NoiseTexture, 'white'),
      uFactors: four(params.RingsFactors),
      uTint: four(params.DiffuseColor),
      uAlpha: four(params.Alpha),
    },
    RINGS,
  );
};

/** 大气画到多高；客户端的只有 1% 左右，照原样几乎看不见，放大一些 */
export const airTop = (layer: BodyLayer): number =>
  1 + ((layer.params.AtmosphereFactors?.[0] ?? 1.01) - 1) * 2.5;

/** @param hue 地表的那张颜色贴图；大气自己只写了一个乘数 */
export const air = (
  layer: BodyLayer,
  context: PlanetContext,
  hue: string | undefined,
): ShaderMaterial =>
  layerMaterial(
    { blend: 'add' },
    context,
    {
      uSunDir: SUN,
      uTint: four(layer.params.AtmosphereColor),
      uTop: airTop(layer),
      tHue: context.texture(hue),
      uHasHue: hue ? 1 : 0,
    },
    AIR,
    { side: BackSide },
  );

export const PLANET_SHADERS: Record<string, Shader> = {
  earthlikeplanet: ground('earth'),
  sandstormplanet: ground('earth'),
  oceanplanet: ground('ocean'),
  iceplanet: ground('ice'),
  lavaplanet: ground('lava'),
  simplemoon: ground('moon'),
  thunderstormplanet: (layer, context) =>
    (layer.blend === 'solid' ? ground('storm') : clouds)(layer, context),
  gasgiant: gas,
  earthlikeclouds: clouds,
  rings,
};
