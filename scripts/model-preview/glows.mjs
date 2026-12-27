/**
 * 船体配方里直接写的发光部件：面片、探照灯、光雾。位置和颜色的算法照 trinity 的 EveSOF.cpp（MIT）；
 * 光雾的着色器没有公开，画法见 effects.ts。纯函数。
 */
import { compose, direction, four, point, saturate } from './math.mjs';
import { colorOf } from './recipe.mjs';

const boneOf = ({ boneIndex }) => (boneIndex > 0 ? boneIndex : undefined);

/** 发光面片，例如纪念涂装的全息图案 */
function planes(sets, faction, { lights, meshes }) {
  for (const set of sets) {
    for (const item of set.items ?? []) {
      const base = colorOf(faction, item.colorType).map((v) => v * (item.intensity ?? 1));
      const color = saturate(base, item.saturation ?? 1).slice(0, 3);
      const scaling = item.scaling ?? [1, 1, 1];
      // 这里前两个数是缩放，后两个是偏移，和面片着色器的顺序相反
      const swap = (value) => {
        const [sx, sy, x, y] = four(value, [1, 1, 0, 0]);
        return [x, y, sx, sy];
      };
      meshes.push({
        geometry: null,
        mesh: 0,
        area: 0,
        count: 1,
        bone: boneOf(item),
        matrix: compose(item.position, item.rotation, scaling),
        blend: 'add',
        kind: 'layers',
        color,
        fresnel: [0, -1],
        maps: [set.layer1MapResPath, set.layer2MapResPath, set.maskMapResPath].map(
          (map) => map ?? null,
        ),
        transforms: [swap(item.layer1Transform), swap(item.layer2Transform), [0, 0, 1, 1]],
        scrolls: [
          four(item.layer1Scroll, [0, 0, 0, 0]),
          four(item.layer2Scroll, [0, 0, 0, 0]),
          [0, 0, 0, 0],
        ],
      });
      const turn = compose(item.position, item.rotation);
      for (const light of item.lights ?? []) {
        lights.push({
          bone: boneOf(item),
          position: point(turn, light.translation ?? [0, 0, 0]),
          direction: direction(turn, [0, 0, 1]),
          color: saturate(color, light.saturation ?? 1)
            .slice(0, 3)
            .map((v) => v * (light.intensity ?? 1)),
          radius: (light.outerScaleMultiplier ?? 1) * Math.max(...scaling),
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
 * @param thrust 引擎出力，0 到 1；有的灯跟着引擎亮
 */
function spotlights(sets, faction, thrust, { lights, flares, meshes }) {
  for (const set of sets) {
    for (const item of set.items ?? []) {
      const at = item.transform;
      if (!at) continue;
      const bone = boneOf(item);
      const color = colorOf(faction, item.colorType);
      const saturation = item.saturation ?? 1;
      const power = item.boosterGainInfluence ? thrust : 1;
      const [x, y, z] = [0, 4, 8].map((i) => at.slice(i, i + 3));
      const position = at.slice(12, 15);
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
          color: tinted(color, saturation * 0.75, 0.5 * cone),
          // 顺着光看时淡下去
          fresnel: [1, -1],
          maps: [set.coneTextureResPath, null, null],
          transforms: Array.from({ length: 3 }, () => [0, 0, 1, 1]),
          scrolls: Array.from({ length: 3 }, () => [0, 0, 0, 0]),
        });
      }
      const [flare, , sprite] = item.spriteScale ?? [1, 1, 1];
      const glow = (size, tint, more) =>
        tint.some((v) => v > 0) &&
        size > 0 &&
        flares.push({ bone, position, size: [size, size], color: tint, ...more });
      glow(sprite, tinted(color, saturation * 0.9, 0.75 * (item.spriteIntensity ?? 0) * power));
      glow(flare, tinted(color, saturation, (item.flareIntensity ?? 0) * power), { facing });
      if (item.light && length > 0) {
        const { light } = item;
        const angle = (Math.atan(Math.max(width, height) / (2 * length)) * 180) / Math.PI;
        const lit = saturate(color, saturation * (light.saturation ?? 1)).slice(0, 3);
        lights.push({
          bone,
          position: position.map((v, i) => v + (light.translation?.[i] ?? 0)),
          direction: facing,
          color: lit.map((v) => v * (light.intensity ?? 1) * cone),
          radius: length * (light.outerScaleMultiplier ?? 1),
          innerRadius: length * (light.innerScaleMultiplier ?? 1),
          cone: [
            Math.min(89, angle * (light.outerAngleMultiplier ?? 1)),
            Math.min(88, angle * (light.innerAngleMultiplier ?? 1)),
          ],
        });
      }
    }
  }
}

/** 光雾：一团发光的椭球，中间可以有个更亮的光源 */
function hazes(sets, faction, thrust, { lights, meshes }) {
  for (const set of sets) {
    for (const item of set.items ?? []) {
      const bone = boneOf(item);
      const base = colorOf(faction, item.colorType);
      const power = item.boosterGainInfluence ? thrust : 1;
      const level = (item.hazeBrightness ?? 0) * power;
      const scaling = item.scaling ?? [1, 1, 1];
      if (level > 0) {
        meshes.push({
          bone,
          geometry: null,
          mesh: 0,
          area: 0,
          count: 1,
          matrix: compose(item.position, item.rotation, scaling),
          blend: 'add',
          kind: 'haze',
          color: saturate(base, item.saturation ?? 1)
            .slice(0, 3)
            .map((v) => v * level),
          falloff: item.hazeFalloff ?? 3,
          source: [item.sourceSize ?? 0, item.sourceBrightness ?? 0],
        });
      }
      const turn = compose(item.position, item.rotation);
      const size = Math.max(...scaling);
      for (const light of item.lights ?? []) {
        lights.push({
          bone,
          position: point(turn, light.translation ?? [0, 0, 0]),
          direction: direction(turn, [0, 0, 1]),
          color: saturate(base, light.saturation ?? 1)
            .slice(0, 3)
            .map((v) => v * (light.intensity ?? 1) * power),
          radius: (light.outerScaleMultiplier ?? 1) * size,
          innerRadius: (light.innerScaleMultiplier ?? 1) * size,
          ...(light.noiseAmplitude && {
            noise: [light.noiseAmplitude, light.noiseFrequency ?? 1],
          }),
        });
      }
    }
  }
}

/** @param thrust 引擎出力，0 到 1 */
export function glowsOf(hull, faction, groups, thrust) {
  const found = { lights: [], flares: [], meshes: [] };
  const shown = (sets) =>
    (sets ?? []).filter((set) => groups.has(set.visibilityGroup ?? 'primary'));
  planes(shown(hull.planeSets), faction, found);
  spotlights(shown(hull.spotlightSets), faction, thrust, found);
  hazes(shown(hull.hazeSets), faction, thrust, found);
  return found;
}
