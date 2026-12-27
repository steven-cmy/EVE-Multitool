/**
 * 模型自带的骨骼动画：平时、跃迁、会战等姿势各循环一段，换姿势时放一遍过渡；转子之类的始终在转。
 * 过渡都播完才切到下一段，中途改主意的等这一段播完，和客户端的状态机一样。
 */
import { Bone, Group, Matrix4, Quaternion, Skeleton, Vector3 } from 'three';
import { type ModelRig, type Pose, POSES, type WarpStage } from './modelApi';

export type RigStage = 'normal' | WarpStage;

/** 停在哪种姿势；`to` 是正在换成哪种，`since` 是从哪一刻开始的（秒） */
interface State {
  at: string;
  to?: string;
  since: number;
}

/** 放到哪了；换涂装后接着放 */
export interface RigPose {
  body: State;
  doors: State;
  rest: Pose;
  warping: boolean;
  open: boolean;
}

interface Track {
  bone: number;
  frames: number;
  values: Float32Array;
}
interface Clip {
  duration: number;
  tracks: Track[];
}
type Clips = Map<string, Clip>;

/** 每格：位置 3 个数，旋转 4 个数，缩放 3 个数 */
const SIZE = 10;
const REST = new Matrix4();
/** 两段接不上时用这么久过渡（秒） */
const BLEND = 0.4;
/** 两次开火之间停多久（秒）。实际的循环时间差得很远，不照着等 */
const FIRE_GAP = 1.5;
/** 采矿这类一直照着的，开火动画很长，中间不停 */
const LONG_FIRE = 10;

/** 一组姿势和它们之间的过渡 */
class Machine {
  state: State;

  constructor(
    private readonly clips: Clips,
    /** 没有直接的过渡时经过哪种姿势 */
    private readonly hub: string,
    start: string,
  ) {
    this.state = { at: start, since: 0 };
  }

  /** 正在放哪一段 */
  get key(): string {
    const { at, to } = this.state;
    return to ? `${at}>${to}` : at;
  }

  jump(to: string, now: number): void {
    this.state = { at: to, since: now };
  }

  /** 这一段放了多久；过渡停在最后一格 */
  elapsed(now: number): number {
    const passed = Math.max(0, now - this.state.since);
    if (!this.state.to) return passed;
    return Math.min(passed, this.clips.get(this.key)!.duration - 1e-3);
  }

  /** 走到这一刻，朝 `goal` 换 */
  step(goal: string, now: number): void {
    const { to, since } = this.state;
    if (to) {
      if (now - since < this.clips.get(this.key)!.duration) return;
      this.jump(to, now);
    }
    // 最多经过一次中间的姿势
    for (let i = 0; i < 2 && !this.state.to && this.state.at !== goal; i++) {
      const next = this.next(this.state.at, goal);
      if (this.clips.has(`${this.state.at}>${next}`)) {
        this.state = { at: this.state.at, to: next, since: now };
      } else this.jump(next, now);
    }
  }

  private next(at: string, goal: string): string {
    const { clips, hub } = this;
    if (at === hub || goal === hub || clips.has(`${at}>${goal}`)) return goal;
    return clips.has(`${at}>${hub}`) || clips.has(`${hub}>${goal}`) ? hub : goal;
  }
}

export class Rig {
  /** 放进场景里，骨骼的矩阵才会更新 */
  readonly root = new Group();
  readonly skeleton: Skeleton;
  private readonly body: Machine;
  private readonly doors: Machine;
  /** 不跃迁时是哪种姿势 */
  private rest: Pose;
  private warping = false;
  private opened = false;
  private reloading = false;
  private readonly bones: Bone[];
  private readonly bindings: number[];
  private readonly names: Map<string, number>;
  private readonly clips: Clips = new Map();
  /** 开火的几段，轮着放 */
  private readonly shots: Clip[];
  /** 从没变形的位置到现在的位置，按 `bindings` 的编号 */
  private readonly moved: Matrix4[];
  private readonly turnTo = new Quaternion();
  private readonly placeTo = new Vector3();
  /** 换段的那一刻各骨骼在哪，慢慢过渡到新的一段 */
  private blend?: { start: number; places: Vector3[]; turns: Quaternion[]; scales: Vector3[] };
  private shown?: string;

  constructor(rig: ModelRig, samples: Float32Array) {
    this.bones = rig.bones.map(({ parent, position, rotation, scale }) => {
      const bone = new Bone();
      bone.position.set(...position);
      bone.quaternion.set(...rotation);
      if (scale) bone.scale.set(...scale);
      // 父骨骼总排在前面，但这时还没建好整个数组，下面再接
      bone.userData.parent = parent;
      return bone;
    });
    for (const bone of this.bones) {
      const parent = this.bones[bone.userData.parent as number];
      (parent ?? this.root).add(bone);
    }
    this.root.updateMatrixWorld(true);
    this.bindings = rig.bindings;
    this.names = new Map(rig.bones.flatMap(({ name }, i) => (name ? [[name, i]] : [])));
    const inverses = rig.bones.map(({ inverse }, i) =>
      inverse ? new Matrix4().fromArray(inverse) : this.bones[i]!.matrixWorld.clone().invert(),
    );
    this.skeleton = new Skeleton(
      rig.bindings.map((bone) => this.bones[bone]!),
      rig.bindings.map((bone) => inverses[bone]!),
    );
    this.moved = rig.bindings.map(() => new Matrix4());
    let offset = 0;
    for (const [stage, { duration, tracks }] of Object.entries(rig.clips)) {
      this.clips.set(stage, {
        duration,
        tracks: tracks.map(({ bone, frames }) => {
          const values = samples.subarray(offset, offset + frames * SIZE);
          offset += frames * SIZE;
          return { bone, frames, values };
        }),
      });
    }
    this.shots = [...this.clips].filter(([name]) => /^fire\d?$/.test(name)).map(([, clip]) => clip);
    this.rest = rig.start ?? 'normal';
    this.body = new Machine(this.clips, 'normal', this.rest);
    this.doors = new Machine(this.clips, 'closed', 'closed');
    this.apply(this.clips.get('normal'), 0);
    this.apply(this.clips.get(this.rest), 0);
    this.settle();
  }

  /** 有没有骨骼；没有的只分跃迁的三段 */
  get bends(): boolean {
    return this.bones.length > 0;
  }

  /** 平时的姿势会不会动 */
  get moves(): boolean {
    return Boolean(this.clips.get('normal')?.tracks.some(({ frames }) => frames > 1));
  }

  /** 能选的姿势，不算跃迁；战术驱逐舰只有三种模式 */
  get poses(): Pose[] {
    const found = POSES.filter((pose) =>
      pose === 'fire' ? this.shots.length > 0 : this.clips.has(pose),
    );
    return found.includes('speed') ? found.filter((pose) => pose !== 'normal') : found;
  }

  /** 现在选的姿势 */
  get chosen(): Pose {
    return this.rest;
  }

  /** 有没有机库门 */
  get hasDoors(): boolean {
    return this.clips.has('closed>open');
  }

  /** 能不能装填 */
  get reloads(): boolean {
    return this.clips.has('normal>reload');
  }

  /** 现在处在跃迁的哪一段，灯光和特效跟着它换 */
  get stage(): RigStage {
    const { at, to } = this.body.state;
    if (to === 'warp') return 'toWarp';
    if (at !== 'warp') return 'normal';
    return to ? 'toNormal' : 'warp';
  }

  /** 这个名称的骨骼现在的位置；只有炮台的安装位置有名称 */
  joint(name: string): Matrix4 | undefined {
    const bone = this.names.get(name);
    return bone === undefined ? undefined : this.bones[bone]!.matrixWorld;
  }

  /** 有没有整套跃迁动画 */
  get warps(): boolean {
    return ['normal>warp', 'warp', 'warp>normal'].every((stage) => this.clips.has(stage));
  }

  /** 有没有始终在动的部分 */
  get spins(): boolean {
    return Boolean(this.clips.get('layer')?.tracks.length);
  }

  /** `now` 是现在的时刻（秒）；`snap` 是不播过程，直接换过去 */
  warp(on: boolean, now: number, snap = false): void {
    if (!this.warps) return;
    this.warping = on;
    if (snap) this.jump(now);
  }

  /** 直接换过去，不过渡 */
  private jump(now: number): void {
    this.body.jump(this.goal, now);
    this.shown = this.blend = undefined;
  }

  /** 换姿势；没有这种姿势的不动 */
  take(pose: Pose, now: number, snap = false): void {
    if (!this.poses.includes(pose)) return;
    this.rest = pose;
    if (snap) this.jump(now);
  }

  /** 开关机库门；跃迁时总是关着的 */
  open(on: boolean, now: number, snap = false): void {
    this.opened = on;
    if (snap) this.doors.jump(on ? 'open' : 'closed', now);
  }

  /** 装填一次，完了接着做原来的事。收起来的先展开 */
  reload(): void {
    if (!this.reloads) return;
    this.reloading = true;
    if (this.rest === 'packed') this.rest = 'normal';
  }

  get pose(): RigPose {
    const { rest, warping, opened: open } = this;
    return { body: { ...this.body.state }, doors: { ...this.doors.state }, rest, warping, open };
  }

  restore({ body, doors, rest, warping, open }: RigPose): void {
    const known = ({ at, to }: State) =>
      this.clips.has(to ? `${at}>${to}` : at) || (at === 'closed' && !to);
    // 换子系统后可能没有原来的姿势
    if (!known(body) || !this.poses.includes(rest)) return;
    this.body.state = { ...body };
    if (known(doors)) this.doors.state = { ...doors };
    Object.assign(this, { rest, warping, opened: open });
  }

  /** 灯光和特效在跃迁的这一段里走到第几秒。从会战直接跃迁的那段长短不同，按比例算 */
  elapsed(now: number): number {
    const { stage } = this;
    if (stage === 'toWarp') return this.warped(now) * this.clips.get('normal>warp')!.duration;
    if (stage === 'toNormal') {
      return (1 - this.warped(now)) * this.clips.get('warp>normal')!.duration;
    }
    return this.body.elapsed(now);
  }

  /** 进入跃迁的程度，0 到 1 */
  warped(now: number): number {
    const { stage } = this;
    if (stage === 'normal') return 0;
    if (stage === 'warp') return 1;
    const part = this.body.elapsed(now) / this.clips.get(this.body.key)!.duration;
    return stage === 'toWarp' ? part : 1 - part;
  }

  /** 走到这一刻，返回正在放的那一段是不是在动 */
  update(now: number): boolean {
    this.body.step(this.goal, now);
    if (this.body.key === 'reload') {
      this.reloading = false;
      this.body.jump('normal', now);
      this.body.step(this.goal, now);
    }
    this.doors.step(this.opened && !this.warping ? 'open' : 'closed', now);
    const { body, doors } = this;
    const [clip, seconds] = this.playing(now);
    const before = this.shown;
    const changed = before !== undefined && before !== body.key;
    this.shown = body.key;
    if (changed) {
      // 过渡放完了才换的：从它的最后一格接着走
      const done = before.includes('>') ? this.clips.get(before) : undefined;
      if (done) this.apply(done, done.duration - 1e-3);
      this.blend = {
        start: now,
        places: this.bones.map(({ position }) => position.clone()),
        turns: this.bones.map(({ quaternion }) => quaternion.clone()),
        scales: this.bones.map(({ scale }) => scale.clone()),
      };
    }
    this.apply(clip, seconds);
    const blending = this.mix(now, changed);
    const door = this.clips.get(doors.key);
    this.apply(door, doors.elapsed(now));
    this.apply(this.clips.get('layer'), now);
    this.settle();
    return (
      blending ||
      body.key === 'fire' ||
      [clip, door].some((playing) => playing?.tracks.some(({ frames }) => frames > 1))
    );
  }

  /** 船体没变形时的坐标 → 现在的坐标；没有挂在骨骼上的不动 */
  matrix(binding?: number): Matrix4 {
    if (binding === undefined) return REST;
    return this.moved[binding] ?? this.moved[0] ?? REST;
  }

  private get goal(): string {
    if (this.warping) return 'warp';
    return this.reloading ? 'reload' : this.rest;
  }

  /** 现在该放的片段，和放到第几秒 */
  private playing(now: number): [Clip | undefined, number] {
    const { body, shots } = this;
    const seconds = body.elapsed(now);
    if (body.key !== 'fire') return [this.clips.get(body.key), seconds];
    const { duration } = shots[0]!;
    const period = duration + (duration < LONG_FIRE ? FIRE_GAP : 0);
    const count = Math.floor(seconds / period);
    const shot = shots[count % shots.length]!;
    const into = seconds - count * period;
    return into < shot.duration ? [shot, into] : [this.clips.get('normal'), into - shot.duration];
  }

  /** 从换段那一刻的样子过渡到新的一段；`fresh` 是刚换，本来就接得上的不用过渡 */
  private mix(now: number, fresh: boolean): boolean {
    const { blend } = this;
    if (!blend) return false;
    if (fresh) {
      const joined = this.bones.every(
        ({ position, quaternion, scale }, i) =>
          scale.distanceToSquared(blend.scales[i]!) < 1e-4 &&
          position.distanceToSquared(blend.places[i]!) < 1e-4 &&
          quaternion.angleTo(blend.turns[i]!) < 1e-2,
      );
      if (joined) this.blend = undefined;
    }
    const part = (now - blend.start) / BLEND;
    if (part >= 1) this.blend = undefined;
    if (!this.blend) return false;
    const eased = part * part * (3 - 2 * part);
    this.bones.forEach(({ position, quaternion, scale }, i) => {
      scale.lerpVectors(blend.scales[i]!, scale, eased);
      position.lerpVectors(blend.places[i]!, position, eased);
      quaternion.slerpQuaternions(blend.turns[i]!, quaternion.clone(), eased);
    });
    return true;
  }

  private settle(): void {
    this.root.updateMatrixWorld(true);
    this.bindings.forEach((bone, i) =>
      this.moved[i]!.multiplyMatrices(
        this.bones[bone]!.matrixWorld,
        this.skeleton.boneInverses[i]!,
      ),
    );
  }

  private apply(clip: Clip | undefined, seconds: number): void {
    if (!clip) return;
    const share = (seconds % clip.duration) / clip.duration;
    for (const { bone, frames, values } of clip.tracks) {
      const at = share * (frames - 1);
      const from = Math.floor(at) * SIZE;
      const to = Math.min(frames - 1, Math.floor(at) + 1) * SIZE;
      const target = this.bones[bone]!;
      target.position.fromArray(values, from).lerp(this.placeTo.fromArray(values, to), at % 1);
      target.quaternion
        .fromArray(values, from + 3)
        .slerp(this.turnTo.fromArray(values, to + 3).normalize(), at % 1)
        .normalize();
      target.scale.fromArray(values, from + 7).lerp(this.placeTo.fromArray(values, to + 7), at % 1);
    }
  }
}
