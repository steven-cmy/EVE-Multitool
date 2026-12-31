import type { EffectState } from '../../src/modules/items/ui/preview/modelApi';

/** 一个特效文件，和它摆在船体的哪里 */
export interface LiveSource {
  path?: string;
  tree: object;
  translation?: readonly number[];
  rotation?: readonly number[];
  scaling?: readonly number[];
  /** 是活动特效 */
  event?: boolean;
  /** 文件不全、不画的是第几项 */
  /** 放几秒就收 */
  lasts?: number;
  skip?: Partial<Record<keyof EffectState, number[]>>;
}

export interface LiveInput {
  sources: LiveSource[];
  /** 船体的半径 */
  size: number;
  locators: Map<string, object[]>;
  faction: Record<string, unknown>;
  /** 打开的活动给控制器的值 */
  variables: Record<string, number>;
  /** 船体配方里直接写的发光部件 */
  glows: Partial<EffectState>;
  /** 断开的星门，一直是熄灭的 */
  disconnected?: boolean;
  /** 从头放起，不先走到稳定的样子 */
  fresh?: boolean;
}

/** 船体动画正在放哪一段 */
export type LiveStage = 'NormalLoop' | 'Normal2Warp' | 'WarpLoop' | 'Warp2Normal';

export interface Live {
  /** 认不认停靠；引擎以外还有没有东西会变 */
  readonly docks: boolean;
  /** 有没有状态机要看击杀数 */
  readonly kills: boolean;
  /** `speed` 是航速占最大航速的比例 */
  fly(to: { speed?: number; docked?: boolean; warping?: boolean }): void;
  stage(range: LiveStage, gateOff?: boolean): void;
  /** 改控制器的变量 */
  vary(values: Record<string, number>): void;
  /** 镜头朝后的方向，和离船多远 */
  look(cameraRotation: readonly number[], distanceToCamera: number): void;
  /** `quiet`：不放特效，直接落到这个数字 */
  kill(count: number, quiet?: boolean): void;
  /** 往前走这么多秒；第一次先走到稳定的样子 */
  step(seconds: number): void;
  /** 不看过程，直接到稳定的样子 */
  rest(): void;
  /** 这一刻的清单。项数和顺序不变，没变的项是同一个对象，只能看不能改 */
  read(): EffectState;
  readonly states: (string | undefined)[][];
}

export function createLive(input: LiveInput): Live;
/** 去掉永远看不见的节点 */
export function pruned(tree: object): object;
