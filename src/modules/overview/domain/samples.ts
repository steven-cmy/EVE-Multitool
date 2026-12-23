import type { BracketIconName } from '@/shared/ui/brackets/icons';

/** ship 和 drone 总会上色；structure、other 是否上色由配置里的开关决定 */
export type SampleKind = 'ship' | 'drone' | 'npc' | 'structure' | 'other';

/** 建筑的状态，文字在 overview.preview.structure 里 */
export type StructureState = 'vulnerable' | 'reinforced' | 'anchoring';

export type Vec3 = readonly [number, number, number];

/** 预览用的假想对象：类型是真实的，驾驶员和军团是编的 */
export interface SampleObject {
  id: string;
  typeID: number;
  groupID: number;
  icon: BracketIconName;
  kind: SampleKind;
  states: number[];
  /** 驾驶员；没有驾驶员的对象显示类型名 */
  pilot?: string;
  /** NPC 不是敌对的（比如统合部），图标不染红 */
  neutral?: boolean;
  /** 舰船的名字，或者建筑、星门、空间站、天体自己的名字（游戏里建筑和天体总是以星系名开头） */
  shipName?: string;
  corporation?: string;
  alliance?: string;
  tag?: string;
  /** 只有建筑有：停靠在里面的人数（跳桥不能停靠，没有这一项）和状态 */
  structure?: { docked?: number; state: StructureState };
  /** 米 */
  distance: number;
  /** 米/秒：总速度、径向、横向 */
  velocity?: number;
  radial?: number;
  transversal?: number;
  size: number;
  /** 起始画面里的位置（百分比）；有 place 时不用 */
  x: number;
  y: number;
  /** 讲究前后左右站位的场景直接给位置：起始视角下从自己舰船往右、往上、往远处多少（画面里的米） */
  place?: Vec3;
}

/** 画面上方留给目标栏，下方留给自己的装备，对象都画在中间这段 */
export const screenY = (y: number): number => 24 + y * 0.6;

/** 小队：零星几个对象，每种关系各一个 */
export const SAMPLES: readonly SampleObject[] = [
  {
    id: 'fleet',
    typeID: 11987,
    groupID: 832,
    icon: 'cruiser_16',
    kind: 'ship',
    states: [11, 12, 14],
    pilot: 'Ada Voss',
    shipName: 'Lifeline',
    corporation: 'HOME',
    alliance: 'ALLY',
    distance: 4200,
    velocity: 212,
    radial: -8,
    transversal: 211,
    size: 260,
    x: 22,
    y: 62,
  },
  {
    id: 'corp',
    typeID: 12015,
    groupID: 358,
    icon: 'cruiser_16',
    kind: 'ship',
    states: [12, 14],
    pilot: 'Bran Okoye',
    shipName: 'Second Shift',
    corporation: 'HOME',
    alliance: 'ALLY',
    distance: 11800,
    velocity: 640,
    radial: 120,
    transversal: 628,
    size: 270,
    x: 36,
    y: 76,
  },
  {
    id: 'blue',
    typeID: 17720,
    groupID: 26,
    icon: 'cruiser_16',
    kind: 'ship',
    states: [16],
    pilot: 'Cato Lindqvist',
    shipName: 'Tailwind',
    corporation: 'PALS',
    alliance: 'FRND',
    distance: 26000,
    velocity: 1480,
    radial: -310,
    transversal: 1447,
    size: 250,
    x: 13,
    y: 34,
  },
  {
    id: 'war',
    typeID: 587,
    groupID: 25,
    icon: 'frigate_16',
    kind: 'ship',
    states: [13, 19],
    pilot: 'Dax Mercer',
    shipName: 'Knife',
    corporation: 'WAR',
    alliance: 'FOES',
    tag: '1',
    distance: 18400,
    velocity: 2350,
    radial: -1900,
    transversal: 1383,
    size: 35,
    x: 62,
    y: 28,
  },
  {
    id: 'criminal',
    typeID: 601,
    groupID: 237,
    icon: 'rookie_16',
    kind: 'ship',
    states: [51, 9, 48],
    pilot: 'Edda Quill',
    shipName: 'Oops',
    corporation: 'SOLO',
    distance: 7300,
    velocity: 0,
    radial: 0,
    transversal: 0,
    size: 30,
    x: 48,
    y: 55,
  },
  {
    id: 'suspect',
    typeID: 28606,
    groupID: 941,
    icon: 'industrialcommand_16',
    kind: 'ship',
    states: [50, 48],
    pilot: 'Finn Arroyo',
    shipName: 'Heavy Bag',
    corporation: 'ROCK',
    distance: 9100,
    velocity: 74,
    radial: 20,
    transversal: 71,
    size: 800,
    x: 73,
    y: 72,
  },
  {
    id: 'neutral',
    typeID: 670,
    groupID: 29,
    icon: 'capsule_16',
    kind: 'ship',
    states: [48, 10],
    pilot: 'Gwen Tarrant',
    shipName: "Gwen Tarrant's Capsule",
    corporation: 'NEWB',
    distance: 15200,
    velocity: 150,
    radial: 150,
    transversal: 0,
    size: 25,
    x: 84,
    y: 46,
  },
  {
    id: 'dread',
    typeID: 19722,
    groupID: 485,
    icon: 'dreadnought_16',
    kind: 'ship',
    states: [19],
    pilot: 'Hale Sorokin',
    shipName: 'Anvil',
    corporation: 'WAR',
    alliance: 'FOES',
    tag: 'A',
    distance: 41000,
    velocity: 0,
    radial: 0,
    transversal: 0,
    size: 2870,
    x: 71,
    y: 13,
  },
  {
    id: 'drone',
    typeID: 2185,
    groupID: 100,
    icon: 'droneattack_16',
    kind: 'drone',
    states: [13],
    distance: 3100,
    velocity: 1310,
    radial: -200,
    transversal: 1295,
    size: 25,
    x: 42,
    y: 40,
  },
  {
    id: 'npc',
    typeID: 2384,
    groupID: 562,
    icon: 'npcfrigate_16',
    kind: 'npc',
    states: [],
    distance: 22600,
    velocity: 28,
    radial: 60,
    transversal: 405,
    size: 45,
    x: 83,
    y: 24,
  },
  {
    id: 'wreck',
    typeID: 26468,
    groupID: 186,
    icon: 'wrecknpc',
    kind: 'other',
    states: [],
    distance: 13500,
    size: 70,
    x: 56,
    y: 86,
  },
  {
    id: 'emptyWreck',
    typeID: 26468,
    groupID: 186,
    icon: 'wrecklootednpc',
    kind: 'other',
    states: [36, 37],
    distance: 16900,
    size: 70,
    x: 90,
    y: 88,
  },
  {
    id: 'gate',
    typeID: 16,
    groupID: 10,
    icon: 'stargate',
    kind: 'other',
    states: [],
    shipName: 'Port Vesper',
    distance: 58000,
    size: 15000,
    x: 28,
    y: 12,
  },
  {
    id: 'station',
    typeID: 54,
    groupID: 15,
    icon: 'station',
    kind: 'other',
    states: [],
    shipName: 'J100001 IV - Vesper Freight Depot',
    distance: 74000000,
    size: 22000,
    x: 8,
    y: 14,
  },
  {
    id: 'citadel',
    typeID: 35832,
    groupID: 1657,
    icon: 'citadelmedium',
    kind: 'structure',
    states: [12, 14],
    shipName: 'J100001 - Home Port',
    corporation: 'HOME',
    alliance: 'ALLY',
    structure: { docked: 7, state: 'vulnerable' },
    distance: 132000,
    size: 24000,
    x: 43,
    y: 10,
  },
  {
    id: 'rock',
    typeID: 1230,
    groupID: 462,
    icon: 'asteroidmedium',
    kind: 'other',
    states: [],
    distance: 8800,
    size: 1400,
    x: 7,
    y: 84,
  },
  {
    id: 'planet',
    typeID: 11,
    groupID: 7,
    icon: 'planet',
    kind: 'other',
    states: [],
    shipName: 'J100001 IV',
    distance: 9400000000,
    size: 6100000,
    x: 93,
    y: 64,
  },
];

/** 敌对 NPC 的图标是红色的 */
export const isHostile = (object: SampleObject): boolean =>
  object.kind === 'npc' && !object.neutral;

/** 示例里的战斗情况：锁定的目标、对你伤害最高的五个对象（从高到低）、在舰队里广播的人 */
export interface Combat {
  locked: string[];
  damage: string[];
  broadcasting: string[];
}

export const SMALL_COMBAT: Combat = {
  locked: ['war', 'criminal'],
  damage: ['war', 'dread', 'npc'],
  broadcasting: ['fleet'],
};
