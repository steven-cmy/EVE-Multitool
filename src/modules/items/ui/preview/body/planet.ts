/**
 * 行星和卫星各层的着色器。贴图、颜色和参数来自客户端的配方，地形是这颗天体自己的两张高度图；
 * 着色器没有公开，这里按参数的名称和贴图的内容自己写，和游戏里不会完全一样。
 */
import {
  BackSide,
  FrontSide,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  type ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import type { BodyLayer } from './bodyApi';
import { four, type LayerContext, layerMaterial } from './shading';

/** 光从哪边来；预览里固定，转到背面能看到夜晚 */
export const SUN = new Vector3(-0.72, 0.28, 0.63).normalize();

export interface PlanetContext extends LayerContext {
  /** 高度图，主要的和次要的 */
  heights: (string | undefined)[];
  /** 天体的编号，用来错开高度图，让用同一张图的天体不一样 */
  seed: number;
  /** 大气的颜色，没有大气的是黑的 */
  air: Vector3;
  /** 有人居住的才有城市灯光 */
  populated: boolean;
}

const COMMON = /* glsl */ `
uniform vec3 uSunDir;
const float PI = 3.14159265;
vec3 ink(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
/** 云的厚薄：CloudsFactors 依次是偏移、强度、指数 */
float cover(float thick, vec4 factors) { return clamp(pow(max(thick, 0.0001), max(factors.z, 0.05)) * factors.y - factors.x, 0.0, 1.0); }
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
uniform vec2 uShift;
uniform vec4 uTiles;
uniform float uOwnUv;
/**
 * 地形是两张高度图相乘，各铺几遍看行星的种类（uTiles），再按天体的编号错开。
 * 着色器没有公开，这是拿游戏截图反推的：冰、熔岩、等离子、温和四颗的地形位置都对得上，
 * 贫瘠行星和卫星只确定了铺法。
 */
float heightAt(vec2 at, vec2 cap, float share, float blur) {
  // 碎石有自己的贴图坐标
  vec2 one = at, two = at;
  if (uOwnUv < 0.5) {
    one = at * uTiles.xy + uShift;
    two = at * uTiles.zw + uShift.yx;
  }
  float first = texture2D(tHeight1, one, blur).r, second = texture2D(tHeight2, two, blur).r;
  float firstCap = texture2D(tHeight1, cap * uTiles.x + uShift, blur).r;
  float secondCap = texture2D(tHeight2, cap * uTiles.z + uShift.yx, blur).r;
  return mix(first, firstCap, share) * mix(second, secondCap, share);
}
/** 高度变化最快的方向和快慢 */
vec3 slope(vec3 dir, float share, float here) {
  // 高度只有 256 档，按原图算会出现一圈圈台阶，用缩小的那几级
  const float E = 0.0008, B = 0.7;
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
uniform sampler2D tFill, tLight, tHue, tExtra, tExtra2;
uniform vec4 uLow, uMid, uHigh, uAlt, uWater, uShallow, uCity;
uniform vec4 uDetail, uGloss, uClouds, uCloudColor, uFlash;
uniform float uHasLight, uSea, uHaze;
uniform vec3 uAir;
void main() {
  vec3 dir = normalize(vDir);
  float share = uOwnUv > 0.5 ? 0.0 : capShare(dir);
  vec3 flatNormal = normalize(vNormalDir);
  vec3 toEye = normalize(cameraPosition - vWorld);
  float high = heightAt(vUv, dir.xz * 0.35, share, 0.0);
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
  float toSun = dot(normal, uSunDir), level = dot(flatNormal, uSunDir);
  vec3 light = mix(vec3(1.0), sunlight(tLight, level, facing), uHasLight) * max(0.0, mix(toSun, 1.0, 0.05)) * smoothstep(-0.05, 0.15, level);
  vec3 shine = vec3(pow(max(0.0, dot(normal, normalize(uSunDir + toEye))), 60.0)) * gloss * light;
  // 大气叠加上去的颜色，边缘那一圈最亮
  vec3 haze = texture2D(tHue, vec2(clamp(level * 0.5 + 0.5, 0.01, 0.99), clamp(facing, 0.01, 0.99))).rgb * uHasLight;
  float rim = pow(1.0 - facing, 5.0);
  haze = haze * mix(uHaze, 1.5, rim) + uAir * 1.3 * rim * smoothstep(0.0, 0.9, level);
  float night = 1.0 - smoothstep(-0.12, 0.1, level);
  gl_FragColor = vec4(color * light + shine + haze + glow * mix(1.0, night, uCity.a), 1.0);
}`;

/** 细节图的四个通道，平均是 1 */
const GRAIN = /* glsl */ `
  vec2 tiles = max(vec2(1.0), floor(vec2(uDetail.x) + 0.5)) * vec2(1.0, 0.5);
  vec4 raw = wrap(tFill, vUv, dir, tiles, vec2(0.0));
  vec4 grain = min(raw / max(mean(tFill), 0.04), 2.5);
`;
const LAND = /* glsl */ `
  ${GRAIN}
  float warm = 1.0 - smoothstep(0.1, 0.55, abs(dir.y));
  color = mix(uLow.rgb * grain.g, uMid.rgb * grain.r, smoothstep(0.05, 0.13, high));
  color = mix(color, uAlt.rgb * grain.r, warm * 0.2);
  color = mix(color, uHigh.rgb * grain.b, smoothstep(0.13, 0.3, high)) * 0.23 * mix(1.0, grain.a, 0.7);
`;

const PAINT = {
  earth: `${LAND}
  float shore = max(0.0008, fwidth(high) * 0.7);
  float sea = uSea > 0.0 ? 1.0 - smoothstep(-shore, shore, high - uSea) : 0.0;
  vec3 water = mix(uShallow.rgb, uWater.rgb, smoothstep(0.0, 0.5, 1.0 - high / max(uSea, 0.001))) * 0.45;
  color = mix(color, water, sea);
  rough = 1.0 - sea * 0.9;
  gloss = sea * 0.06;
  float town = texture2D(tExtra2, vUv).r * (1.0 - sea) * (1.0 - share);
  float lamps = pow(texture2D(tExtra, vUv * vec2(4.0, 2.0)).r, 1.4);
  glow = lamps * uCity.rgb * town * 2.2;`,
  ocean: `
  color = mix(uWater.rgb, uShallow.rgb * 0.3, smoothstep(0.03, 0.25, high) * 0.25);
  rough = 0.05;
  gloss = 0.06;
  float veil = wrap(tExtra, vUv, dir, vec2(1.0), vec2(uTime * 0.0004 + uShift.x, 0.0)).r;
  float over = cover(veil, uClouds);
  color = mix(color, uCloudColor.rgb, over);
  gloss *= 1.0 - over;`,
  ice: `${GRAIN}
  color = mix(uLow.rgb, uMid.rgb, smoothstep(0.02, 0.2, high));
  color = mix(color, uHigh.rgb, smoothstep(0.12, 0.4, high));
  color *= (0.2 + 1.7 * min(high, 0.6)) * mix(1.0, mix(grain.r, grain.g, 0.5), 0.5);
  gloss = 0.25 * clamp(uGloss.x, 0.0, 1.0);`,
  lava: `${GRAIN}
  color = mix(uLow.rgb, uMid.rgb, smoothstep(0.0, 0.04, high));
  color = mix(color, uHigh.rgb, smoothstep(0.03, 0.15, high)) * grain.r * 0.35;
  float heat = 1.0 - smoothstep(0.002, 0.036, high);
  heat *= mix(1.0, 0.12, uOwnUv);
  float beat = 0.9 + 0.1 * sin(uTime * 0.6 + high * 60.0);
  float vein = min(0.05, raw.a * raw.a * raw.a);
  glow = (uAlt.rgb * (raw.a * 0.035 + raw.a * raw.a * 0.9 + vein * 5.0) + uCity.rgb * vein * 1.2) * heat * beat;
  // 色调映射会把很亮的颜色冲淡，先提高饱和度
  glow = max(vec3(0.0), mix(vec3(dot(glow, vec3(0.3, 0.59, 0.11))), glow, 1.6));`,
  moon: `${GRAIN}
  color = mix(uHigh.rgb, uMid.rgb, smoothstep(0.02, 0.18, high));
  color = mix(color, uLow.rgb, smoothstep(0.15, 0.45, high));
  // 反射贴图是一片棕色的星云，所以游戏里的卫星都偏暖
  color *= mix(1.0, (grain.r + grain.b) * 0.5, 0.8) * vec3(0.32, 0.27, 0.215);`,
  storm: `
  vec2 drift = vec2(uTime * 0.0005 + uShift.x, 0.0);
  float thick = wrap(tExtra, vUv, dir, vec2(1.0), drift).r;
  color = mix(uMid.rgb * (0.04 + 0.12 * smoothstep(0.0, 0.06, high)), uLow.rgb * (0.4 + thick * 1.6), cover(thick, uClouds));
  rough = 0.35;
  // 每个格子里有一处雷暴，隔几秒亮一下；系统要求减少动态时 uTime 不走，就不闪
  vec2 grid = vUv * vec2(9.0, 5.0), cell = floor(grid);
  vec2 luck = fract(sin(vec2(dot(cell, vec2(12.99, 78.23)), dot(cell, vec2(39.35, 11.14)))) * 43758.55);
  vec2 away = (fract(grid) - 0.35 - 0.3 * luck) * vec2(sqrt(max(0.05, 1.0 - dir.y * dir.y)) * 1.1, 1.0);
  float spot = 1.0 - smoothstep(0.08, 0.3, length(away));
  float strike = pow(max(0.0, sin(uTime * (0.5 + 0.5 * luck.x) + luck.y * 6.28)), 24.0) * (0.75 + 0.25 * sin(uTime * 11.0));
  float bolt = pow(texture2D(tExtra2, vUv * vec2(6.0, 3.0) + luck).g, 2.0);
  glow = (uFlash.rgb + 0.1) * bolt * spot * strike * 6.0 * (1.0 - share);`,
};

const GAS = /* glsl */ `${COMMON}
uniform sampler2D tHeight1, tHeight2, tSwirl, tNoise;
uniform vec4 uA, uB, uC, uCap, uSwirl, uWind, uFuzzy;
uniform float uSeed, uSaturation;
void main() {
  vec3 dir = normalize(vDir);
  vec3 n = normalize(vNormalDir), toEye = normalize(cameraPosition - vWorld);
  float move = uTime * uWind.x;
  vec2 push = texture2D(tSwirl, vUv * vec2(2.0, 1.0) + vec2(move + uSeed, 0.0)).rg - vec2(0.498);
  float away = 1.0 - smoothstep(0.75, 0.97, abs(dir.y));
  // 扭曲图让条带的边缘起伏，也带出椭圆的风暴；横着推会露出图里的竖线，只推一点
  vec2 at = vUv + push * uSwirl.x * vec2(0.03, 0.15) * away;
  // 条带竖着只铺半遍，截图里两颗都是这样
  vec2 belt = at * vec2(1.0, 0.5) + vec2(move, uSeed);
  vec4 share = mix(texture2D(tHeight1, belt), texture2D(tHeight2, belt), 0.3);
  float noise = texture2D(tNoise, at * vec2(1.0, 6.0)).r;
  vec3 color = uA.rgb * share.r + uB.rgb * share.g + uC.rgb * share.b;
  color *= mix(1.0, 0.75 + noise, 0.25 * away) * (0.4 + 0.7 * share.a);
  // 明暗条带的差别比贴图里的大
  color *= pow(color, vec3(0.6)) * dot(color, vec3(0.3, 0.59, 0.11)) * 0.42;
  color = max(vec3(0.0), mix(vec3(dot(color, vec3(0.3, 0.59, 0.11))), color, min(uSaturation, 3.2)));
  color = mix(uCap.rgb * uCap.rgb, color, 0.25 + 0.75 * (1.0 - smoothstep(0.55, 0.95, abs(dir.y))));
  float facing = max(0.0, dot(n, toEye)), toSun = dot(n, uSunDir);
  float light = smoothstep(-0.12, 1.0, toSun);
  // 边缘发虚
  float edge = pow(1.0 - facing, max(1.5, uFuzzy.x));
  color = mix(color, color * 0.6, edge);
  gl_FragColor = vec4(color * light * 0.8, 1.0);
}`;

const CLOUDS = /* glsl */ `${COMMON}
uniform sampler2D tClouds, tCap, tLight;
uniform vec4 uTint, uFactors;
uniform float uAdds, uSeed;
void main() {
  vec3 dir = normalize(vDir);
  vec2 drift = vec2(uTime * 0.0006 + uSeed, 0.0);
  float belt = texture2D(tClouds, vUv + drift).r;
  float cap = texture2D(tCap, dir.xz * 0.5 + 0.5).r;
  float thick = mix(belt, cap, smoothstep(0.72, 0.92, abs(dir.y)));
  float alpha = cover(thick, uFactors);
  alpha = pow(alpha, 1.4);
  vec3 n = normalize(vNormalDir), toEye = normalize(cameraPosition - vWorld);
  float toSun = dot(n, uSunDir), facing = max(0.0, dot(n, toEye));
  vec3 light = sunlight(tLight, toSun, facing) * (0.3 + 0.7 * max(0.0, toSun));
  gl_FragColor = vec4(uTint.rgb * light * 0.85, alpha * smoothstep(0.0, 0.25, facing));
  // 叠加的（等离子行星）没有透明度，直接乘进去
  if (uAdds > 0.5) gl_FragColor.rgb *= gl_FragColor.a * 0.6;
}`;

/** 大气：看着球外面的一圈，越靠近地面越亮，只有白天那边有 */
const AIR = /* glsl */ `${COMMON}
uniform vec3 uAir;
uniform sampler2D tHue;
uniform float uTop;
void main() {
  vec3 ray = normalize(vWorld - cameraPosition);
  vec3 near = cameraPosition - ray * dot(cameraPosition, ray);
  float over = (length(near) - 1.0) / (uTop - 1.0);
  if (over >= 1.0) discard;
  float glow = over < 0.0 ? 0.0 : pow(1.0 - over, 2.5);
  float toSun = dot(normalize(near), uSunDir);
  vec3 tint = uAir * 0.6 + texture2D(tHue, vec2(0.92, 0.02)).rgb * 0.4;
  gl_FragColor = vec4(tint * glow * smoothstep(-0.1, 0.8, toSun), 0.0);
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
    ink(band.rgb) * mix(vec3(0.7), uTint.rgb, 0.4) * (0.75 + 0.5 * grit) * 0.8 * (0.03 + 0.97 * shade),
    band.a * clamp(uAlpha.x * 1.6, 0.0, 1.0) * edge);
}`;

/** 没有压缩的贴图读进来时不重复也没有缩小级，铺好几遍或者往旁边移都会拉出条纹 */
const tiled = (map: Texture): Texture => {
  if (map.wrapS === RepeatWrapping) return map;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
};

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
  ice: 0.009,
  lava: 0.016,
  moon: 0.035,
  storm: 0.012,
};
/** 正对着看时大气叠多少颜色；边缘都一样 */
const HAZE: Record<Kind, number> = {
  earth: 0.12,
  ocean: 0.12,
  ice: 0.15,
  lava: 0.12,
  moon: 0,
  storm: 0.15,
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

/** 两张高度图各铺几遍：横、竖、横、竖 */
const SMALL = new Vector4(2, 1, 3, 1.5);
const LARGE = new Vector4(1, 0.5, 1, 0.5);

const ground =
  (kind: Kind, tiles = SMALL): Shader =>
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
      storm: [maps.CloudsTexture, maps.LightningMap],
    }[kind];
    // 地球那类的灯光只在夜里亮，岩浆一直亮
    const city = four(params[kind === 'lava' ? 'LavaColor1' : 'CityLightColor']);
    city.w = kind === 'earth' ? 1 : 0;
    const detail = four(params[TILES[kind]], [2]);
    if (kind === 'ice') detail.x = 2;
    return layerMaterial(
      layer,
      context,
      {
        uSunDir: SUN,
        tHeight1: tiled(texture(maps.NormalHeight1 ?? heights[0])),
        tHeight2: tiled(texture(maps.NormalHeight2 ?? heights[1] ?? heights[0])),
        uTiles: tiles,
        uShift: new Vector2((seed % 100) / 100, (seed % 10) / 10),
        uOwnUv: maps.NormalHeight1 ? 1 : 0,
        tFill: tiled(texture(maps.FillTexture ?? maps.DetailTexture, 'white')),
        tLight: texture(maps.GroundScattering1, 'white'),
        tHue: texture(maps.GroundScattering2),
        uHasLight: maps.GroundScattering1 && !/global\//.test(maps.GroundScattering1) ? 1 : 0,
        tExtra: tiled(texture(extra[0])),
        tExtra2: tiled(texture(extra[1])),
        uLow: low,
        uMid: mid,
        uHigh: high,
        uAlt: alt ?? four(undefined),
        uWater: four(params.WaterColor),
        uShallow: four(params.shallowWaterColor),
        uCity: city,
        // 海平面写在 MiscFactors 里；沙暴行星也有这个参数，但没有水
        uSea: params.WaterColor ? four(params.MiscFactors).x * 1.08 : 0,
        uHaze: HAZE[kind],
        uAir: context.air,
        uDetail: detail,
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
    // 客户端里标成半透明，照画不写深度，光环背面的半圈会盖到行星前面
    { blend: 'solid' },
    context,
    {
      uSunDir: SUN,
      tHeight1: tiled(texture(heights[0] ?? maps.HeightMap)),
      tHeight2: tiled(texture(heights[1] ?? heights[0] ?? maps.HeightMap)),
      tSwirl: tiled(texture(maps.DistortionMap)),
      tNoise: tiled(texture(maps.NoiseMap)),
      uA: four(params.ringColor1),
      uB: four(params.ringColor2),
      uC: four(params.ringColor3),
      uCap: four(params.CapColor),
      uSwirl: four(params.DistoFactors),
      uWind: four(params.BandingSpeed),
      uSaturation: four(params.Saturation, [1]).x,
      uFuzzy: four(params.FuzzyEdges, [4]),
      uSeed: (seed % 100) / 100,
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
      uSeed: (context.seed % 100) / 100,
      uAdds: layer.blend === 'add' ? 1 : 0,
      tClouds: tiled(context.texture(maps.CloudsTexture)),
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

/** 大气画到多高；客户端的只有百分之几，照原样太薄，放大一些 */
export const airTop = (layer: BodyLayer): number =>
  1 + Math.min(0.045, ((layer.params.AtmosphereFactors?.[0] ?? 1.01) - 1) * 1.6);

/** 大气散射的颜色：配方写了三种颜色的波长，按四次方算出来和游戏里的边缘一致 */
export const airColor = (layer: BodyLayer | undefined): Vector3 => {
  const { AtmosphereColor: tint, wavelengthsMicroMeters: waves } = layer?.params ?? {};
  const thick = 2 + 400 * Math.min(0.015, layer?.params.ScatteringFactors?.[1] ?? 0);
  if (!tint || !waves) return new Vector3();
  const [r, g, b] = [0, 1, 2].map((i) => thick * (tint[i] ?? 0) * (waves[i] ?? 0) ** 4);
  return new Vector3(r, g, b);
};

/** @param hue 地表的那张颜色贴图 */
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
      uAir: context.air,
      uTop: airTop(layer),
      tHue: context.texture(hue),
    },
    AIR,
    { side: BackSide },
  );

export const PLANET_SHADERS: Record<string, Shader> = {
  earthlikeplanet: ground('earth'),
  sandstormplanet: ground('earth', LARGE),
  oceanplanet: ground('ocean'),
  iceplanet: ground('ice'),
  lavaplanet: ground('lava'),
  simplemoon: ground('moon', LARGE),
  thunderstormplanet: (layer, context) =>
    (layer.blend === 'solid' ? ground('storm') : clouds)(layer, context),
  gasgiant: gas,
  earthlikeclouds: clouds,
  rings,
};
