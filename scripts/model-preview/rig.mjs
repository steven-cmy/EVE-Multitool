/**
 * 模型自带的骨骼动画 → 预览要用的数据。纯函数。
 *
 * 客户端的舰船状态机（controller/shipstandard）平时循环 NormalLoop，进跃迁时放一遍 Normal2Warp，
 * 跃迁中循环 WarpLoop，出跃迁时放一遍 Warp2Normal；另一个（shiploop）始终叠加 Layer1Loop，例如转子。
 * 战术驱逐舰还有一个（shipstance），平时按模式循环三种 *ModeLoop 之一。
 */

/** 每秒采样多少次，播放时在两格之间插值 */
const RATE = 20;
/** 位置 3 个数，旋转四元数 4 个数 */
const SIZE = 7;
const CLIPS = {
  normal: 'NormalLoop',
  toWarp: 'Normal2Warp',
  warp: 'WarpLoop',
  toNormal: 'Warp2Normal',
  layer: 'Layer1Loop',
  defense: 'DefensiveModeLoop',
  speed: 'SpeedModeLoop',
  sniper: 'SniperModeLoop',
};

/** 炮台展开以后的姿势 */
export const TURRET_CLIPS = { normal: 'Active' };

/** 没有跃迁动画的船，进入、停在和退出跃迁各放几秒；退出时要等烟冒完 */
const PLAIN_WARP = { toWarp: 5, warp: 5, toNormal: 8 };

/** 会跃迁、但船体不变形的船：骨骼不动，只分出三段给灯光、尾焰和烟用 */
export function withWarp(rig) {
  if (rig?.clips.toWarp && rig.clips.warp && rig.clips.toNormal) return rig;
  const plain = Object.entries(PLAIN_WARP).map(([stage, duration]) => [
    stage,
    { duration, tracks: [] },
  ]);
  // 新加的排在后面：采样数据按片段的顺序读
  return {
    bones: [],
    bindings: [],
    ...rig,
    clips: { ...rig?.clips, ...Object.fromEntries(plain.filter(([stage]) => !rig?.clips[stage])) },
  };
}

const differs = (frames) =>
  frames.some((frame) => frame.some((value, i) => Math.abs(value - frames[0][i]) > 1e-5));

/**
 * @param file 解码后的 .gr2
 * @param curves 解码库的曲线工具：`decode(curve, 维数)` 和 `sample(out, curve, time, cycle, duration)`
 * @param clipNames 取哪几段动画
 * @returns 没有平时姿势的动画时是 undefined。`data` 按 `clips` 的顺序排：逐个片段、逐根骨骼、逐格的位置和旋转
 */
export function rigOf(file, curves, clipNames = CLIPS) {
  const bones = file.models?.[0]?.skeleton?.bones ?? [];
  const byName = new Map(bones.map((bone, i) => [bone.name, i]));
  const bindings = (file.meshes[0].boneBindings ?? []).map(({ name }) => byName.get(name) ?? 0);
  const animations = new Map((file.animations ?? []).map((clip) => [clip.name, clip]));
  if (bindings.length === 0 || !animations.has(clipNames.normal)) return undefined;

  const values = [];
  const clips = {};
  for (const [stage, name] of Object.entries(clipNames)) {
    const clip = animations.get(name);
    if (!clip) continue;
    const count = Math.max(2, Math.ceil(clip.duration * RATE) + 1);
    const tracks = [];
    for (const track of clip.trackGroups?.[0]?.transformTracks ?? []) {
      const bone = byName.get(track.name);
      if (bone === undefined) continue;
      const read = (curve, rest) => {
        const decoded = { ...curves.decode(curve, rest.length), degree: curve.degree ?? 0 };
        return (time) => curves.sample([...rest], decoded, time, false, clip.duration);
      };
      const position = read(track.position, [0, 0, 0]);
      const rotation = read(track.orientation, [0, 0, 0, 1]);
      const frames = Array.from({ length: count }, (_, i) => {
        const time = (clip.duration * i) / (count - 1);
        return [...position(time), ...rotation(time)];
      });
      const moves = differs(frames);
      // 叠加的那一层只管会动的骨骼，其余的跟着别的片段走
      if (stage === 'layer' && !moves) continue;
      const kept = moves ? frames : frames.slice(0, 1);
      tracks.push({ bone, frames: kept.length });
      for (const frame of kept) values.push(...frame);
    }
    clips[stage] = { duration: clip.duration, tracks };
  }
  return {
    info: {
      bones: bones.map((bone) => ({
        parent: bone.parentIndex ?? -1,
        // 有的船把炮台的安装位置做成骨骼，跟着船体变形
        ...(/^locator_/i.test(bone.name) && { name: bone.name }),
        position: Array.from(bone.position ?? [0, 0, 0]),
        rotation: Array.from(bone.orientation ?? [0, 0, 0, 1]),
      })),
      bindings,
      clips,
    },
    data: Float32Array.from(values),
  };
}

export { SIZE as TRACK_SIZE };
