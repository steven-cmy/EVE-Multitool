/**
 * 用得少的几种面片着色器 → 预览要用的一份。纯函数。
 * 着色器都没有公开，参数的用途是对着文件里的取值、贴图和两张星门截图推的。
 */
import { four, single } from './math.mjs';

const UNIT = [0, 0, 1, 1];
const STILL = [0, 0, 0, 0];
const WHISP = [0.35, 0.62, 0.66];

export function sheetReader(values, maps) {
  const value = (name, fallback = STILL) => four(values[name], fallback);
  const rgb = (name, power = 1) =>
    value(name, [1, 1, 1, 1])
      .slice(0, 3)
      .map((v) => v * power);
  const bright = () => single(values.Brightness, 1);
  /** 前两个数是缩放，后两个是偏移；`layers` 的写法反过来 */
  const moved = (name) => {
    const [across, down, right, up] = value(name, [1, 1, 0, 0]);
    return [right, up, across, down];
  };

  return {
    /** 两层图案乘遮罩，和 ubershader 一样，只是边缘的明暗多一个打底 */
    fxv5: () => {
      const [power, strength, floor] = value('FresnelFactors', [1, 0, 1, 0]);
      return {
        kind: 'layers',
        color: rgb('BaseColor'),
        fresnel: [power, strength],
        floor,
        maps: [maps.Layer1Map, maps.Layer2Map, maps.LayerMaskMap, null].map((map) => map ?? null),
        transforms: [moved('Layer1Transform'), moved('Layer2Transform'), UNIT, UNIT],
        scrolls: [value('Layer1Scroll'), value('Layer2Scroll'), STILL, STILL],
      };
    },
    /** 一张贴图乘颜色，不受光。盖住后面的那种，颜色的第四个数是盖住多少 */
    texturecolor: () => ({
      kind: 'flat',
      color: rgb('DiffuseColor', bright()),
      cover: value('DiffuseColor', [1, 1, 1, 1])[3],
      maps: [maps.DiffuseMap ?? null],
      transform: [
        ...value('TextureTranslation').slice(0, 2),
        ...value('TextureScaling', [1, 1, 1, 1]).slice(0, 2),
      ],
    }),
    /** 圆形的光：横着的颜色条从中心读到边缘 */
    flare: () => ({
      kind: 'flat',
      round: true,
      color: rgb('DiffuseColor', bright()),
      cover: 1,
      maps: [maps.GradientMap ?? null],
      transform: UNIT,
    }),
    /** 没有贴图的光斑，里外两个颜色 */
    twocolorflare: () => ({
      kind: 'flat',
      round: true,
      color: rgb('ColorInner'),
      outer: rgb('ColorOutter'),
      cover: 1,
      maps: [null],
      transform: UNIT,
    }),
    /** 立体贴图裹着的壳：两次取样相乘，再乘边缘明暗和按远近的遮罩 */
    fx3dv5: () => ({
      kind: 'shell',
      cover: value('BaseColor', [1, 1, 1, 1])[3],
      color: rgb('BaseColor').map((v, i) => v + value('FxColor')[i]),
      fresnel: value('FresnelFactors', [1, 0, 1, 0]).slice(0, 3),
      layers: [1, 2].map((n) => value(`Layer${n}Transform`, [1, 0, 0, 0])),
      drifts: [1, 2].map((n) => value(`Layer${n}Scroll`).slice(0, 3)),
      mask: {
        center: value('Layer3Center').slice(0, 3),
        scale: value('Layer3Transform').slice(0, 2),
        scroll: value('Layer3Scroll'),
      },
      maps: [maps.LayerAllMap ?? null, maps.LayerMaskMap ?? null],
    }),
    /** 虫洞里的光丝：两层纹路乘遮罩。颜色按温度从颜色条里取，这里用它中间的青色（只有光明之子出现时用到） */
    sunwhisps: () => ({
      kind: 'layers',
      color: WHISP.map((v) => v * bright()),
      fresnel: [1, 0],
      floor: 1,
      maps: [maps.DiffuseMap1, maps.DiffuseMap2, maps.MaskMap, null].map((map) => map ?? null),
      transforms: [value('TextureTransform1', UNIT), value('TextureTransform2', UNIT), UNIT, UNIT],
      scrolls: [value('TextureScroll1'), value('TextureScroll2'), STILL, STILL],
    }),
    /** 方块里的一团光雾 */
    volumesphere: () => {
      const [level, falloff] = value('HazeControl', [1, 4, 0, 0]);
      return {
        geometry: null,
        kind: 'haze',
        color: rgb('HazeColor', level),
        falloff,
        source: [0, 0],
      };
    },
  };
}
