/**
 * 船体配方里直接写的发光部件：面片、探照灯、光雾。位置和颜色的算法照 trinity 的 EveSOF.cpp（MIT）；
 * 光雾的着色器没有公开，画法见 effects.ts。纯函数。
 */
import { ownBone, skinnedBone } from './bones.mjs';
import { compose, direction, four, point, saturate } from './math.mjs';
import { colorOf, HULL_COLOR } from './recipe.mjs';

/**
 * 跟着引擎亮的那些：现在有多亮。没传引擎出力时按 1 算，另外写明 `thrust`，由 live.mjs 乘出力的几次方。
 * @param times 几次方
 */
const driven = ({ boosterGainInfluence }, thrust, times = 1) =>
  !boosterGainInfluence
    ? { power: 1 }
    : thrust === undefined
      ? { power: 1, more: { thrust: times } }
      : { power: thrust };

/** 附带的灯跟着哪根骨骼，不看整组的设置 */
const boneOf = ({ boneIndex }) => (boneIndex > 0 ? boneIndex : undefined);

/**
 * 早期的船体（没标 `sof6`，多是 NPC 空间站和旧建筑）颜色按分组编号写在势力配方里，不用颜色编号；
 * 面片和探照灯也不分可见性分组，没有附带的灯。
 */
const groupColors = (sets, item) =>
  (sets ?? []).find(({ groupIndex = -1 }) => groupIndex !== -1 && groupIndex === item.groupIndex);

/**
 * 面片的颜色和贴图（`srgb`）、光雾的颜色都是屏幕上的颜色，要换成亮度再相乘。
 * 对着游戏截图量过：空堡船坞的雾、甲板上的全息标志和光雾这样算才对得上。
 */
const toLinear = (value) => Math.max(0, value) ** 2.2;

const oldPlaneColor = (faction, item) => {
  const group = groupColors(faction.planeSets, item);
  return group ? (group.color ?? [0, 0, 0]) : (item.color ?? [1, 1, 1]);
};

/** 面片的 `usage`：这种由许多片交叉着叠成一团，侧对镜头的要淡下去 */
const HAZE_PLANES = 5;
/** 太空和机库里的广告牌，画面是游戏里播放的视频；没有视频时只剩一块白板，不画 */
const VIDEO_PLANES = [2, 3];
/** 面片忽明忽暗的方式 */
const FADES = {
  1: (at) => (at % 1 < 0.5 ? 1 : 0),
  2: (at) => at % 1,
  3: (at) => 1 - (at % 1),
  4: (at) => (Math.sin(at * 2 * Math.PI) + 1) / 2,
};
const FADE_SAMPLES = 48;

/** 忽明忽暗的面片，颜色按时间采样 */
function fading({ blinkMode, blinkRate: rate = 1, blinkPhase: phase = 0 }, color) {
  const fade = FADES[blinkMode];
  if (!fade || !(rate > 0)) return undefined;
  // 正弦的相位直接加，另外几种的先乘快慢
  const start = blinkMode === 4 ? phase : phase * rate;
  const values = Array.from({ length: FADE_SAMPLES }, (_, i) =>
    color.map((v) => v * fade(start + i / FADE_SAMPLES)),
  );
  return { color: { period: 1 / rate, values } };
}

/** 客户端的面片上，贴图的顶边在 y 大的一头，和预览用的方片相反：竖着翻过来。[横移, 竖移, 横缩放, 竖缩放] */
const upright = ([x, y, sx, sy]) => [x, y + sy, sx, -sy];

/** 遮罩是 n × n 格的图集时，这一片用哪一格 */
const atlasCell = (size = 1, index = 0) => [
  (index % size) / size,
  Math.floor(index / size) / size,
  1 / size,
  1 / size,
];

/** 发光面片，例如纪念涂装的全息图案 */
function planes(sets, faction, sof6, { lights, meshes }) {
  for (const set of sets) {
    if (VIDEO_PLANES.includes(set.usage)) continue;
    for (const item of set.items ?? []) {
      const base = colorOf(faction, item.colorType).map((v) => v * (item.intensity ?? 1));
      const shade = (
        sof6 ? saturate(base, item.saturation ?? 1) : oldPlaneColor(faction, item)
      ).slice(0, 3);
      const color = shade.map(toLinear);
      // 势力配方里登记了这一组、但没给颜色的不亮，例如过去活动的彩带
      if (color.every((v) => v === 0)) continue;
      const loops = fading(item, color);
      const scaling = item.scaling ?? [1, 1, 1];
      // 这里前两个数是缩放，后两个是偏移，和面片着色器的顺序相反
      const swap = (value) => {
        const [sx, sy, x, y] = four(value, [1, 1, 0, 0]);
        return upright([x, y, sx, sy]);
      };
      meshes.push({
        geometry: null,
        mesh: 0,
        area: 0,
        count: 1,
        bone: skinnedBone(set, item, -1),
        matrix: compose(item.position, item.rotation, scaling),
        blend: 'add',
        kind: 'layers',
        color,
        srgb: true,
        fresnel: [set.usage === HAZE_PLANES ? 1 : 0, -1],
        ...(loops && { loops }),
        maps: [set.layer1MapResPath, set.layer2MapResPath, set.maskMapResPath, null].map(
          (map) => map ?? null,
        ),
        transforms: [
          swap(item.layer1Transform),
          swap(item.layer2Transform),
          upright(atlasCell(set.atlasSize, item.maskMapAtlasIndex)),
          [0, 0, 1, 1],
        ],
        scrolls: [
          four(item.layer1Scroll, [0, 0, 0, 0]),
          four(item.layer2Scroll, [0, 0, 0, 0]),
          [0, 0, 0, 0],
          [0, 0, 0, 0],
        ],
      });
      const turn = compose(item.position, item.rotation);
      for (const light of (sof6 && item.lights) || []) {
        lights.push({
          bone: boneOf(item),
          position: point(turn, light.translation ?? [0, 0, 0]),
          direction: direction(turn, [0, 0, 1]),
          color: saturate(shade, light.saturation ?? 1)
            .slice(0, 3)
            .map((v) => v * (light.intensity ?? 1)),
          radius: (light.outerScaleMultiplier ?? 2) * Math.max(...scaling),
          innerRadius: (light.innerScaleMultiplier ?? 1) * Math.max(...scaling),
        });
      }
    }
  }
}

/** 光锥和光斑的颜色先压到 1 以内，再调饱和度和明度 */
const tinted = (color, saturation, level) =>
  saturate(color, saturation)
    .slice(0, 3)
    .map((v) => (v * level) / Math.max(1, ...color.slice(0, 3)));

/**
 * 探照灯：光锥从原点沿 z 轴照出去，贴图上画的就是整个锥形。
 * @param thrust 引擎出力，见 `glowsOf`；有的灯跟着引擎亮
 */
function spotlights(sets, faction, sof6, thrust, { lights, flares, meshes }) {
  for (const set of sets) {
    for (const item of set.items ?? []) {
      const at = item.transform;
      if (!at) continue;
      const bone = skinnedBone(set, item, 0);
      const color = colorOf(faction, item.colorType ?? HULL_COLOR);
      const saturation = item.saturation ?? 1;
      const { power, more } = driven(item, thrust);
      const [x, y, z] = [0, 4, 8].map((i) => at.slice(i, i + 3));
      const position = at.slice(12, 15);
      // 早期的船体三种颜色分开写，势力没写的这盏灯不亮
      const old = sof6 ? undefined : groupColors(faction.spotlightSets, item);
      if (!sof6 && !old) continue;
      const tint = (name, vivid, level, strength) =>
        old
          ? (old[name] ?? [0, 0, 0]).slice(0, 3).map((v) => v * strength)
          : tinted(color, saturation * vivid, level * strength);
      const [width, height, length] = [x, y, z].map((axis) => Math.hypot(...axis));
      const facing = direction(at, [0, 0, 1]);
      const cone = (item.coneIntensity ?? 0) * power;
      if (cone > 0 && set.coneTextureResPath) {
        meshes.push({
          bone,
          geometry: null,
          mesh: 0,
          area: 0,
          count: 1,
          // 方片的 y 轴朝着灯，贴图上锥尖在 y 大的一头
          matrix: [
            ...[...x, 0],
            ...[...z.map((v) => -v), 0],
            ...[...y, 0],
            ...[...position.map((v, i) => v + z[i] / 2), 1],
          ],
          blend: 'add',
          billboard: true,
          kind: 'layers',
          color: tint('coneColor', 0.75, 0.5, cone),
          // 顺着光看时淡下去
          fresnel: [1, -1],
          maps: [set.coneTextureResPath, null, null, null],
          transforms: Array.from({ length: 4 }, () => [0, 0, 1, 1]),
          scrolls: Array.from({ length: 4 }, () => [0, 0, 0, 0]),
          ...more,
        });
      }
      const [flare, , sprite] = item.spriteScale ?? [1, 1, 1];
      const glow = (size, shade, turned) =>
        shade.some((v) => v > 0) &&
        size > 0 &&
        flares.push({
          bone,
          position,
          size: [size, size],
          color: shade,
          sharp: true,
          ...turned,
          ...more,
        });
      glow(sprite, tint('spriteColor', 0.9, 0.75, (item.spriteIntensity ?? 0) * power));
      glow(flare, tint('flareColor', 1, 1, (item.flareIntensity ?? 0) * power), { facing });
      if (sof6 && item.light && length > 0) {
        const { light } = item;
        const angle = (Math.atan(Math.max(width, height) / (2 * length)) * 180) / Math.PI;
        const lit = saturate(color, saturation * (light.saturation ?? 1)).slice(0, 3);
        lights.push({
          bone: boneOf(item),
          position: position.map((v, i) => v + (light.translation?.[i] ?? 0)),
          direction: facing,
          color: lit.map((v) => v * (light.intensity ?? 1) * cone),
          radius: length * (light.outerScaleMultiplier ?? 1),
          innerRadius: length * (light.innerScaleMultiplier ?? 1),
          cone: [
            Math.min(89, angle * (light.outerAngleMultiplier ?? 1)),
            Math.min(88, angle * (light.innerAngleMultiplier ?? 0.5)),
          ],
          ...more,
        });
      }
    }
  }
}

/** 光雾：一团发光的椭球，中间可以有个更亮的光源 */
function hazes(sets, faction, thrust, { lights, meshes }) {
  for (const set of sets) {
    for (const item of set.items ?? []) {
      const base = colorOf(faction, item.colorType);
      const { power, more } = driven(item, thrust);
      const level = (item.hazeBrightness ?? 1) * power;
      const scaling = item.scaling ?? [1, 1, 1];
      if (level > 0) {
        meshes.push({
          bone: skinnedBone(set, item, -1),
          geometry: null,
          mesh: 0,
          area: 0,
          count: 1,
          matrix: compose(item.position, item.rotation, scaling),
          blend: 'add',
          kind: 'haze',
          color: saturate(base, item.saturation ?? 1)
            .slice(0, 3)
            .map((v) => toLinear(v * level)),
          falloff: item.hazeFalloff ?? 6,
          source: [item.sourceSize ?? 0.2, item.sourceBrightness ?? 2],
          // 先乘出力再换成亮度
          ...driven(item, thrust, 2.2).more,
        });
      }
      const turn = compose(item.position, item.rotation);
      const size = Math.max(...scaling);
      for (const light of item.lights ?? []) {
        lights.push({
          bone: boneOf(item),
          position: point(turn, light.translation ?? [0, 0, 0]),
          direction: direction(turn, [0, 0, 1]),
          color: saturate(base, light.saturation ?? 1)
            .slice(0, 3)
            .map((v) => v * (light.intensity ?? 1) * power),
          radius: (light.outerScaleMultiplier ?? 2) * size,
          innerRadius: (light.innerScaleMultiplier ?? 1) * size,
          ...(light.noiseAmplitude && {
            noise: [light.noiseAmplitude, light.noiseFrequency ?? 1],
          }),
          ...more,
        });
      }
    }
  }
}

/** 直接摆在船体配方里的灯：不画灯本身，只照亮船体 */
function hullLights(sets, faction, { lights }) {
  for (const item of sets.flatMap((set) => set.items ?? [])) {
    const spot = /SpotLight$/.test(item._type ?? '');
    lights.push({
      bone: ownBone(item.boneIndex),
      position: item.position ?? [0, 0, 0],
      direction: direction(compose(undefined, item.rotation), [0, 0, 1]),
      color: colorOf(faction, item.lightColor)
        .slice(0, 3)
        .map((v) => v * (item.brightness ?? 0)),
      radius: item.radius ?? 0,
      innerRadius: item.innerRadius ?? 0,
      ...(spot && { cone: [item.outerAngle ?? 0, item.innerAngle ?? 0] }),
      ...(item.noiseAmplitude && { noise: [item.noiseAmplitude, item.noiseFrequency ?? 1] }),
    });
  }
}

/** @param thrust 引擎出力，0 到 1；不传时按 1 算，跟着引擎亮的另外标上 `thrust` */
export function glowsOf(hull, faction, groups, thrust) {
  const found = { lights: [], flares: [], meshes: [] };
  const shown = (sets) =>
    (sets ?? []).filter((set) => groups.has(set.visibilityGroup ?? 'primary'));
  const sof6 = Boolean(hull.sof6);
  const always = (sets) => (sof6 ? shown(sets) : (sets ?? []));
  planes(always(hull.planeSets), faction, sof6, found);
  spotlights(always(hull.spotlightSets), faction, sof6, thrust, found);
  hazes(shown(hull.hazeSets), faction, thrust, found);
  hullLights(shown(hull.lightSets), faction, found);
  return found;
}
