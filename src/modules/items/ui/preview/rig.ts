/**
 * 模型自带的骨骼动画：平时的姿势，进跃迁展开，跃迁中，出跃迁收回；转子之类的始终在转。
 * 展开和收回都播完才切到下一段，中途改主意的等这一段播完，和客户端的状态机一样。
 */
import { Bone, Group, Matrix4, Quaternion, Skeleton, Vector3 } from 'three';
import type { ModelRig, Stance, WarpStage } from './modelApi';

export type RigStage = 'normal' | WarpStage;

/** 放到哪了；换涂装后接着放 */
export interface RigPose {
  stage: RigStage;
  since: number;
  warping: boolean;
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

/** 每格：位置 3 个数，旋转 4 个数 */
const SIZE = 7;
const REST = new Matrix4();
const AFTER: Record<RigStage, RigStage> = {
  normal: 'normal',
  toWarp: 'warp',
  warp: 'warp',
  toNormal: 'normal',
};

export class Rig {
  /** 放进场景里，骨骼的矩阵才会更新 */
  readonly root = new Group();
  readonly skeleton: Skeleton;
  /** 正在放哪一段，从哪一刻开始（秒） */
  stage: RigStage = 'normal';
  /** 战术驱逐舰的模式，换掉平时的姿势；没有这种姿势的船照旧 */
  stance?: Stance;
  private since = 0;
  private warping = false;
  private readonly bones: Bone[];
  private readonly bindings: number[];
  private readonly names: Map<string, number>;
  private readonly clips: Partial<Record<RigStage | 'layer' | Stance, Clip>> = {};
  /** 从没变形的位置到现在的位置，按 `bindings` 的编号 */
  private readonly moved: Matrix4[];
  private readonly turnTo = new Quaternion();
  private readonly placeTo = new Vector3();

  constructor(rig: ModelRig, samples: Float32Array) {
    this.bones = rig.bones.map(({ parent, position, rotation }) => {
      const bone = new Bone();
      bone.position.set(...position);
      bone.quaternion.set(...rotation);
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
    this.skeleton = new Skeleton(rig.bindings.map((bone) => this.bones[bone]!));
    this.moved = rig.bindings.map(() => new Matrix4());
    let offset = 0;
    for (const [stage, { duration, tracks }] of Object.entries(rig.clips)) {
      this.clips[stage as RigStage] = {
        duration,
        tracks: tracks.map(({ bone, frames }) => {
          const values = samples.subarray(offset, offset + frames * SIZE);
          offset += frames * SIZE;
          return { bone, frames, values };
        }),
      };
    }
    this.apply(this.clips.normal, 0);
    this.settle();
  }

  /** 有没有骨骼；没有的只分跃迁的三段 */
  get bends(): boolean {
    return this.bones.length > 0;
  }

  /** 平时的姿势会不会动 */
  get moves(): boolean {
    return Boolean(this.clips.normal?.tracks.some(({ frames }) => frames > 1));
  }

  /** 这个名称的骨骼现在的位置；只有炮台的安装位置有名称 */
  joint(name: string): Matrix4 | undefined {
    const bone = this.names.get(name);
    return bone === undefined ? undefined : this.bones[bone]!.matrixWorld;
  }

  /** 有没有整套跃迁动画 */
  get warps(): boolean {
    return (['toWarp', 'warp', 'toNormal'] as const).every((stage) => this.clips[stage]);
  }

  /** 有没有始终在动的部分 */
  get spins(): boolean {
    return Boolean(this.clips.layer?.tracks.length);
  }

  /** `at` 是现在的时刻（秒）；`now` 是不播过程，直接换过去 */
  warp(on: boolean, at: number, now = false): void {
    if (!this.warps) return;
    this.warping = on;
    if (now) this.enter(on ? 'warp' : 'normal', at);
  }

  get pose(): RigPose {
    return { stage: this.stage, since: this.since, warping: this.warping };
  }

  restore({ stage, since, warping }: RigPose): void {
    Object.assign(this, { stage, since, warping });
  }

  /** 这一段放了多久；展开和收回停在最后一格 */
  elapsed(at: number): number {
    const passed = Math.max(0, at - this.since);
    const end = this.playing?.duration ?? 0;
    return AFTER[this.stage] === this.stage ? passed : Math.min(passed, end - 1e-3);
  }

  /** 进入跃迁的程度，0 到 1 */
  warped(at: number): number {
    if (this.stage === 'normal') return 0;
    if (this.stage === 'warp') return 1;
    const part = this.elapsed(at) / this.clips[this.stage]!.duration;
    return this.stage === 'toWarp' ? part : 1 - part;
  }

  /** 走到这一刻，返回正在放的那一段是不是在动 */
  update(at: number): boolean {
    const settled = this.stage === 'normal' || this.stage === 'warp';
    if (!settled && at - this.since >= this.clips[this.stage]!.duration) {
      this.enter(AFTER[this.stage], at);
    }
    if (this.stage === 'normal' && this.warping) this.enter('toWarp', at);
    else if (this.stage === 'warp' && !this.warping) this.enter('toNormal', at);
    this.apply(this.playing, this.elapsed(at));
    this.apply(this.clips.layer, at);
    this.settle();
    return Boolean(this.playing?.tracks.some(({ frames }) => frames > 1));
  }

  /** 船体没变形时的坐标 → 现在的坐标；没有挂在骨骼上的不动 */
  matrix(binding?: number): Matrix4 {
    if (binding === undefined) return REST;
    return this.moved[binding] ?? this.moved[0] ?? REST;
  }

  /** 现在该放的片段 */
  private get playing(): Clip | undefined {
    const stance = this.stage === 'normal' && this.stance && this.clips[this.stance];
    return stance || this.clips[this.stage];
  }

  private enter(stage: RigStage, at: number): void {
    this.stage = stage;
    this.since = at;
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
    }
  }
}
