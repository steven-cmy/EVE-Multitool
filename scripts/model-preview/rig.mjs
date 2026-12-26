/**
 * 模型自带的骨骼动画 → 预览要用的数据。纯函数。
 *
 * 客户端的状态机（controller/shipstandard、shipstance、deployablespaceobject 等）都是一个样子：每种姿势循环一段，
 * 换姿势时放一遍过渡的那一段，没有过渡的直接换。姿势叫 `siege`，从平时换过去的过渡叫 `normal>siege`。
 * 另有始终叠加的一层（shiploop 的 Layer1Loop，例如转子）和航母的机库门，各管各的骨骼。
 */

/** 每秒采样多少次，播放时在两格之间插值 */
const RATE = 20;
/** 位置 3 个数，旋转四元数 4 个数，缩放 3 个数 */
const SIZE = 10;

const UNSCALED = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** 每段动画在客户端里的几种叫法，用第一个有的 */
const CLIPS = {
  normal: ['NormalLoop', 'InactiveLoop', 'Inactive', 'OffLoop', 'LOOP_Closed'],
  warp: ['WarpLoop', 'Warp'],
  'normal>warp': ['Normal2Warp'],
  'warp>normal': ['Warp2Normal'],
  // 会战、堡垒、紧急修复和工业核心
  siege: ['SiegeLoop'],
  'normal>siege': ['StartSiege', 'Normal2Siege'],
  'siege>normal': ['EndSiege', 'Siege2Normal'],
  'siege>warp': ['Siege2Warp'],
  attack: ['AttackLoop'],
  'normal>attack': ['Normal2Attack'],
  'attack>normal': ['Attack2Normal'],
  'attack>warp': ['Attack2Warp'],
  'attack>siege': ['Attack2Siege'],
  'siege>attack': ['Siege2Attack'],
  siegeAttack: ['SiegeAttackLoop'],
  'siege>siegeAttack': ['Siege2SiegeAttack'],
  'attack>siegeAttack': ['Attack2SiegeAttack'],
  'siegeAttack>siege': ['SiegeAttack2Siege'],
  'siegeAttack>attack': ['SiegeAttack2Attack'],
  // 战术驱逐舰的三种模式
  defense: ['DefensiveModeLoop'],
  speed: ['SpeedModeLoop'],
  sniper: ['SniperModeLoop'],
  'defense>speed': ['Defensive2Speed'],
  'defense>sniper': ['Defensive2Sniper'],
  'speed>defense': ['Speed2Defensive'],
  'speed>sniper': ['Speed2Sniper'],
  'sniper>defense': ['Sniper2Defensive'],
  'sniper>speed': ['Sniper2Speed'],
  // 可部署设备、星门这类：启动，和被触发
  active: ['ActiveLoop', 'Active', 'ActivationLoop', 'LOOP_Rotation'],
  'normal>active': [
    'ActiveStart',
    'Inactive2Active',
    'InactiveLoop2ActiveLoop',
    'Activation',
    'Off2Active',
    'Opening',
  ],
  'active>normal': [
    'ActiveEnd',
    'Active2Inactive',
    'Active2InActive',
    'Deactivate',
    'Active2Off',
    'Closing',
  ],
  trigger: ['TriggerLoop'],
  'normal>trigger': ['TriggerStart'],
  'trigger>normal': ['TriggerEnd'],
  // 下面几段只管自己那几根骨骼
  layer: ['Layer1Loop'],
  closed: ['Doors_Closed', 'DoorClosed'],
  open: ['Doors_open', 'DoorOpen'],
  'closed>open': ['Doors_Closed2Open', 'DoorClosed2Open'],
  'open>closed': ['Doors_open2Closed', 'DoorOpen2Closed'],
};
const DOORS = ['closed', 'open', 'closed>open', 'open>closed'];

/** 装在船上的炮台：只要展开以后的姿势 */
export const MOUNTED_CLIPS = { normal: ['Active'] };
/** 单独看的炮台：平时是展开的；开火有几段的轮着放（EveTurretSet::GetFireAnimationName） */
export const TURRET_CLIPS = {
  normal: ['Active'],
  packed: ['Inactive'],
  'normal>packed': ['Pack'],
  'packed>normal': ['Deploy'],
  fire: ['Fire'],
  fire1: ['Fire01'],
  fire2: ['Fire02'],
  fire3: ['Fire03'],
  fire4: ['Fire04'],
  fire5: ['Fire05'],
  'normal>reload': ['Reload'],
};

/** 一放下来就是启动的（状态机里的初始值），其余的平时没有启动 */
const STARTS_ACTIVE =
  /\/(deployablespaceobject\w*|structure_build_activatable|generic_activation_twostate\w*|tcu|tgg02\w*)\.red$/i;

/** 刚打开时是哪种姿势；战术驱逐舰是推进模式 */
export function startOf(rig, controllers = []) {
  if (rig.clips.speed) return 'speed';
  const files = controllers.map((file) => (typeof file === 'string' ? file : (file?.path ?? '')));
  return rig.clips.active && files.some((file) => STARTS_ACTIVE.test(file)) ? 'active' : 'normal';
}

/** 没有跃迁动画的船，进入、停在和退出跃迁各放几秒；退出时要等烟冒完 */
const PLAIN_WARP = { 'normal>warp': 5, warp: 5, 'warp>normal': 8 };

/** 会跃迁、但船体不变形的船：骨骼不动，只分出三段给灯光、尾焰和烟用 */
export function withWarp(rig) {
  const missing = Object.entries(PLAIN_WARP).filter(([stage]) => !rig?.clips[stage]);
  if (missing.length === 0) return rig;
  return {
    bones: [],
    bindings: [],
    ...rig,
    // 新加的排在后面：采样数据按片段的顺序读
    clips: {
      ...rig?.clips,
      ...Object.fromEntries(missing.map(([stage, duration]) => [stage, { duration, tracks: [] }])),
    },
  };
}

const differs = (frames) =>
  frames.some((frame) => frame.some((value, i) => Math.abs(value - frames[0][i]) > 1e-5));

/** 一段动画里每根骨骼的位置和旋转；不动的只留一格 */
function tracksOf(clip, byName, curves) {
  const count = Math.max(2, Math.ceil(clip.duration * RATE) + 1);
  return (clip.trackGroups?.[0]?.transformTracks ?? []).flatMap((track) => {
    const bone = byName.get(track.name);
    if (bone === undefined) return [];
    const read = (curve, rest) => {
      const decoded = { ...curves.decode(curve, rest.length), degree: curve.degree ?? 0 };
      return (time) => curves.sample([...rest], decoded, time, false, clip.duration);
    };
    const position = read(track.position, [0, 0, 0]);
    const rotation = read(track.orientation, [0, 0, 0, 1]);
    // 3×3 矩阵，只用对角线上的缩放
    const scale = track.scaleShear ? read(track.scaleShear, UNSCALED) : () => UNSCALED;
    const frames = Array.from({ length: count }, (_, i) => {
      const time = (clip.duration * i) / (count - 1);
      const [x, , , , y, , , , z] = scale(time);
      return [...position(time), ...rotation(time), x, y, z];
    });
    return [{ bone, frames: differs(frames) ? frames : frames.slice(0, 1) }];
  });
}

/**
 * @param file 解码后的 .gr2
 * @param curves 解码库的曲线工具：`decode(curve, 维数)` 和 `sample(out, curve, time, cycle, duration)`
 * @param clipNames 取哪几段动画
 * @returns 一段都没有时是 undefined。`data` 按 `clips` 的顺序排：逐个片段、逐根骨骼、逐格的位置和旋转
 */
export function rigOf(file, curves, clipNames = CLIPS) {
  const bones = file.models?.[0]?.skeleton?.bones ?? [];
  const byName = new Map(bones.map((bone, i) => [bone.name, i]));
  const bindings = (file.meshes[0].boneBindings ?? []).map(({ name }) => byName.get(name) ?? 0);
  const animations = new Map((file.animations ?? []).map((clip) => [clip.name, clip]));
  const sampled = new Map();
  for (const [stage, names] of Object.entries(clipNames)) {
    const clip = names.map((name) => animations.get(name)).find(Boolean);
    if (!clip) continue;
    // 有的过渡长度是 0，等于直接换
    const duration = Math.max(0.05, clip.duration);
    sampled.set(stage, { duration, tracks: tracksOf(clip, byName, curves) });
  }
  if (bindings.length === 0 || sampled.size === 0) return undefined;

  // 有过渡、却没有停下来那一段的：停在过渡的那一头
  for (const [stage, { duration, tracks }] of [...sampled]) {
    const [from, to] = stage.split('>');
    if (!to || to === 'reload') continue;
    for (const [pose, frame] of [
      [from, 0],
      [to, -1],
    ]) {
      if (sampled.has(pose)) continue;
      const still = tracks.map(({ bone, frames }) => ({ bone, frames: [frames.at(frame)] }));
      sampled.set(pose, { duration, tracks: still });
    }
  }
  // 平时的姿势没有动画时用模型原来的
  if (!sampled.has('normal')) sampled.set('normal', { duration: 1, tracks: [] });

  // 叠加的那一层和机库门只管自己会动的骨骼，其余的跟着别的片段走
  const moving = (stages) =>
    new Set(
      stages.flatMap((stage) =>
        (sampled.get(stage)?.tracks ?? [])
          .filter(({ frames }) => frames.length > 1)
          .map(({ bone }) => bone),
      ),
    );
  for (const stages of [['layer'], DOORS]) {
    const own = moving(stages);
    for (const stage of stages) {
      const clip = sampled.get(stage);
      if (clip) clip.tracks = clip.tracks.filter(({ bone }) => own.has(bone));
    }
  }

  const values = [];
  const clips = {};
  for (const [stage, { duration, tracks }] of sampled) {
    clips[stage] = {
      duration,
      tracks: tracks.map(({ bone, frames }) => ({ bone, frames: frames.length })),
    };
    for (const { frames } of tracks) for (const frame of frames) values.push(...frame);
  }
  return {
    info: {
      bones: bones.map((bone) => ({
        parent: bone.parentIndex ?? -1,
        // 有的船把炮台的安装位置做成骨骼，跟着船体变形
        ...(/^locator_/i.test(bone.name) && { name: bone.name }),
        position: Array.from(bone.position ?? [0, 0, 0]),
        rotation: Array.from(bone.orientation ?? [0, 0, 0, 1]),
        ...(bone.scaleShear && { scale: [0, 4, 8].map((k) => bone.scaleShear[k]) }),
        ...(bone.inverse && { inverse: Array.from(bone.inverse) }),
      })),
      bindings,
      clips,
    },
    data: Float32Array.from(values),
  };
}

export { SIZE as TRACK_SIZE };
