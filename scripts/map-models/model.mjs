/** 解码后的模型、配方和特效 → 地图用的文件。纯函数，不读文件。 */
import { compose, multiply } from '../model-preview/math.mjs';
import { startOf } from '../model-preview/rig.mjs';
import { joinFile } from './container.mjs';
import { packMesh } from './packed.mjs';

/** 三角形超过这么多的，换低一级 */
const MOST_TRIANGLES = 170_000;
/** 中等精细的：在这么多像素以内看不出和最高一级的区别 */
const MID_LOD = 160;
/** 比这还粗的不用：是给屏幕上十来个像素时看的，放大了墙面有洞 */
const LEAST_LOD = 80;
/** 岩石最大只有几十像素 */
const ROCK_LOD = 80;
/** 一根骨骼最多留几格动画 */
const MOST_FRAMES = 601;
/** 每格：位置 3、旋转 4、缩放 3 */
const FRAME = 10;

/** 精细的和中等的各用第几级 */
export function pickLevels(levels) {
  // 只有一份低精度的文件时，再粗也只能用它
  const usable = levels.findLastIndex(({ lod }) => lod >= LEAST_LOD);
  const last = usable < 0 ? levels.length - 1 : usable;
  const first = (fits) => {
    const found = levels.findIndex(fits);
    return found < 0 ? last : Math.min(found, last);
  };
  const high = first(({ triangles }) => triangles <= MOST_TRIANGLES);
  return {
    high,
    mid: Math.max(
      high,
      first(({ lod }) => lod <= MID_LOD),
    ),
  };
}

export function pickRock(levels) {
  const exact = levels.findIndex(({ lod }) => lod === ROCK_LOD);
  return exact < 0 ? pickLevels(levels).mid : exact;
}

/** 等间隔取，落在两格中间的插值 */
function thinned(frames) {
  if (frames.length <= MOST_FRAMES) return frames;
  return Array.from({ length: MOST_FRAMES }, (_, i) => {
    const at = (i * (frames.length - 1)) / (MOST_FRAMES - 1);
    const from = Math.floor(at);
    const [a, b, part] = [frames[from], frames[Math.min(frames.length - 1, from + 1)], at - from];
    // 同一个朝向可以写成相反的四个数
    const same = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
    const out = a.map((v, k) => v + (b[k] * (k > 2 && k < 7 ? same : 1) - v) * part);
    const long = Math.hypot(...out.slice(3, 7)) || 1;
    return out.map((v, k) => (k > 2 && k < 7 ? v / long : v));
  });
}

/** 一段动画里每根骨骼的各格 */
function framesOf({ info, data }, wanted) {
  let offset = 0;
  for (const [name, { tracks }] of Object.entries(info.clips)) {
    const read = tracks.map(({ bone, frames }) => ({
      bone,
      frames: Array.from({ length: frames }, () =>
        Array.from(data.subarray(offset, (offset += FRAME))),
      ),
    }));
    if (name === wanted) return read;
  }
  return [];
}

/** 旋转、缩放、位移组成的矩阵的逆，按列存 */
function invert(m) {
  const [a, b, c] = [m.slice(0, 3), m.slice(4, 7), m.slice(8, 11)];
  const cross = (u, v) => [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const rows = [cross(b, c), cross(c, a), cross(a, b)];
  const size = dot(a, rows[0]) || 1;
  const [x, y, z] = rows.map((row) => row.map((v) => v / size));
  const at = m.slice(12, 15);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0].concat(
    [x, y, z].map((row) => -dot(row, at)),
    1,
  );
}

/**
 * 骨骼换成平时那段动画第一格的姿势，这样不下载动画也有正确的样子；没变形时的逆矩阵用原来的。
 * @param rig 见 rig.mjs 的 rigOf
 * @returns `motion` 是平时那段动画的文件，一动不动的没有
 */
export function restOf(rig, controllers) {
  const worlds = [];
  const bones = rig.info.bones.map(({ parent, position, rotation, scale, inverse }) => {
    const own = compose(position, rotation, scale);
    worlds.push(parent < 0 ? own : multiply(own, worlds[parent]));
    return { parent, position, rotation, scale, inverse: inverse ?? invert(worlds.at(-1)) };
  });
  const start = startOf(rig.info, controllers);
  const pose = (clip) => {
    for (const { bone, frames } of framesOf(rig, clip)) {
      const [first] = frames;
      Object.assign(bones[bone], {
        position: first.slice(0, 3),
        rotation: first.slice(3, 7),
        scale: first.slice(7, 10),
      });
    }
  };
  pose('normal');
  if (start !== 'normal') pose(start);
  const moving = framesOf(rig, start)
    .filter(({ frames }) => frames.length > 1)
    .map(({ bone, frames }) => ({ bone, frames: thinned(frames) }));
  if (moving.length === 0) return { bones };
  const clip = {
    duration: rig.info.clips[start].duration,
    tracks: moving.map(({ bone, frames }) => ({ bone, frames: frames.length })),
  };
  return {
    bones,
    motion: joinFile({ clips: { normal: clip } }, [
      Float32Array.from(moving.flatMap(({ frames }) => frames.flat())),
    ]),
  };
}

/** 一级网格的文件 */
/** 最远的一点离原点多远（米），三位有效数字 */
export function reachOf({ position }) {
  let most = 0;
  for (let i = 0; i < position.length; i += 3) {
    most = Math.max(most, Math.hypot(position[i], position[i + 1], position[i + 2]));
  }
  return Number(most.toPrecision(3));
}

export function meshFile({ bindings, areas, ...mesh }, bones) {
  const { head, body } = packMesh(mesh);
  return joinFile({ ...head, areas, ...(bindings && bones && { rig: { bones, bindings } }) }, [
    body,
  ]);
}

const TEXTURES = ['albedo', 'normal', 'material', 'glow'];
/** 单精度转成十进制有一长串，留五位就够 */
export const short = (value) => {
  if (typeof value === 'number') return Number(value.toPrecision(5));
  if (Array.isArray(value)) return value.map(short);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, short(item)]));
};

/** 不透明和镂空的分区，只留画的时候要的；玻璃不画 */
export const mapAreas = (areas) =>
  areas
    .filter(({ surface }) => surface !== 'glass')
    .map(({ surface, index, count, materials, glow, textures }) => ({
      index,
      count,
      ...(surface && { clip: true }),
      materials: short(materials.map(({ diffuse, fresnel }) => ({ diffuse, fresnel }))),
      glow: short(glow),
      textures: {
        ...Object.fromEntries(
          TEXTURES.filter((name) => textures[name]).map((name) => [name, textures[name]]),
        ),
        // 镂空的形状在配方里和涂装范围是同一张贴图
        ...(surface && textures.paintMask && { cutout: textures.paintMask }),
      },
    }));

/** 贴图文件不超过这么多字节的，边长不超过前面的数；按一个像素一字节的格式加上各级缩小图算 */
const SIDES = [
  [512, 360_000],
  [1024, 1_450_000],
];
/** 最大的一张贴图多大。浏览器靠它知道再要更大的也没有用 */
export const sideOf = (bytes) => SIDES.find(([, most]) => bytes <= most)?.[0] ?? 2048;
