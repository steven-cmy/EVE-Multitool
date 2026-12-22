import type { BracketIconName } from '@/shared/ui/brackets/icons';

/** ship 和 drone 总会上色；structure、other 是否上色由配置里的开关决定 */
export type SampleKind = 'ship' | 'drone' | 'npc' | 'structure' | 'other';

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
  shipName?: string;
  corporation?: string;
  alliance?: string;
  tag?: string;
  /** 米 */
  distance: number;
  /** 米/秒：总速度、径向、横向 */
  velocity?: number;
  radial?: number;
  transversal?: number;
  size: number;
  /** 太空画面里的位置（百分比） */
  x: number;
  y: number;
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
    icon: 'dronemediumscout_16',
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
    distance: 9400000000,
    size: 6100000,
    x: 93,
    y: 64,
  },
];

type Hull = readonly [typeID: number, groupID: number, icon: BracketIconName, size: number];
const HULLS = {
  muninn: [12015, 358, 'cruiser_16', 270],
  eagle: [12011, 358, 'cruiser_16', 260],
  ferox: [16227, 419, 'battlecruiser_16', 480],
  hurricane: [24702, 419, 'battlecruiser_16', 520],
  guardian: [11987, 832, 'cruiser_16', 260],
  scimitar: [11978, 832, 'cruiser_16', 250],
  machariel: [17738, 27, 'battleship_16', 1150],
  damnation: [22474, 540, 'battlecruiser_16', 540],
  sabre: [22456, 541, 'destroyer_16', 90],
  flycatcher: [22464, 541, 'destroyer_16', 90],
  stiletto: [11198, 831, 'frigate_16', 40],
  ares: [11202, 831, 'frigate_16', 40],
  naglfar: [19722, 485, 'dreadnought_16', 2870],
  revelation: [19720, 485, 'dreadnought_16', 2650],
  thanatos: [23911, 547, 'carrier_16', 3100],
  apostle: [37604, 1538, 'forceauxiliary_16', 2900],
  avatar: [11567, 30, 'titan_16', 13800],
  capsule: [670, 29, 'capsule_16', 25],
} as const satisfies Record<string, Hull>;

interface Wing {
  hulls: Partial<Record<keyof typeof HULLS, number>>;
  states: number[];
  corporation: string;
  alliance?: string;
  /** 舰队中心和散开程度（百分比）、到你的距离（米） */
  at: readonly [x: number, y: number, spread: number, distance: number];
}

const WINGS: readonly Wing[] = [
  // 己方：同舰队、同联盟、蓝名
  {
    hulls: { muninn: 26, scimitar: 7, damnation: 2, sabre: 3, stiletto: 3, apostle: 2 },
    states: [11, 14],
    corporation: 'HOME',
    alliance: 'ALLY',
    at: [32, 62, 4.5, 24_000],
  },
  {
    hulls: { ferox: 18, guardian: 4, thanatos: 3 },
    states: [16],
    corporation: 'PALS',
    alliance: 'FRND',
    at: [24, 40, 4, 31_000],
  },
  // 敌方：交战、声望极差、声望不良
  {
    hulls: { eagle: 34, guardian: 9, damnation: 2, flycatcher: 4, ares: 4 },
    states: [13, 19],
    corporation: 'WAR',
    alliance: 'FOES',
    at: [60, 38, 5, 34_000],
  },
  {
    hulls: { hurricane: 20, scimitar: 5, naglfar: 8, revelation: 4, avatar: 2 },
    states: [18],
    corporation: 'GRIM',
    alliance: 'RIVL',
    at: [70, 60, 4.5, 46_000],
  },
  // 看热闹的
  {
    hulls: { machariel: 5, capsule: 6, sabre: 1 },
    states: [48],
    corporation: 'NEWB',
    at: [48, 50, 14, 90_000],
  },
];

const FIRST = ['Ada', 'Bran', 'Cato', 'Dax', 'Edda', 'Finn', 'Gwen', 'Hale', 'Iris', 'Joss'];
const LAST = ['Voss', 'Okoye', 'Lindqvist', 'Mercer', 'Quill', 'Arroyo', 'Tarrant', 'Sorokin'];

/** 固定种子的伪随机数：每次打开都是同一场仗，改配置前后才好对比 */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** 会战：两百多个对象挤在一起，看重叠时还认不认得出来 */
export function buildBattle(): SampleObject[] {
  const random = seeded(20);
  // 三个均匀分布相加，近似正态：中间密、四周疏
  const spread = () => (random() + random() + random() - 1.5) * 2;
  const clamp = (value: number) => Math.min(96, Math.max(3, value));
  const objects: SampleObject[] = [];

  const place = (at: Wing['at']) => ({
    x: clamp(at[0] + spread() * at[2]),
    y: clamp(at[1] + spread() * at[2]),
    distance: Math.max(1200, Math.round(at[3] * (1 + spread() * 0.25))),
  });
  const motion = (top: number) => {
    const velocity = Math.round(random() * top);
    const radial = Math.round(velocity * (random() * 2 - 1));
    return { velocity, radial, transversal: Math.round(Math.sqrt(velocity ** 2 - radial ** 2)) };
  };

  for (const wing of WINGS) {
    for (const [name, count] of Object.entries(wing.hulls)) {
      const [typeID, groupID, icon, size] = HULLS[name as keyof typeof HULLS];
      for (let n = 0; n < count; n++) {
        const serial = objects.length;
        const pilot = `${FIRST[serial % FIRST.length]} ${LAST[Math.floor(serial / FIRST.length) % LAST.length]}`;
        objects.push({
          id: `ship-${serial}`,
          typeID,
          groupID,
          icon,
          kind: 'ship',
          states: [...wing.states],
          pilot: serial < FIRST.length * LAST.length ? pilot : `${pilot} II`,
          shipName: `Hull ${serial + 1}`,
          corporation: wing.corporation,
          ...(wing.alliance && { alliance: wing.alliance }),
          ...place(wing.at),
          ...motion(size > 2000 ? 90 : 1400),
          size,
        });
      }
    }
  }

  const scatter = (
    count: number,
    base: Pick<SampleObject, 'typeID' | 'groupID' | 'icon' | 'kind' | 'states' | 'size'>,
    at: Wing['at'],
    top = 0,
  ) => {
    for (let n = 0; n < count; n++)
      objects.push({
        ...base,
        id: `object-${objects.length}`,
        states: [...base.states],
        ...place(at),
        ...(top > 0 && motion(top)),
      });
  };
  const drone = {
    typeID: 2488,
    groupID: 100,
    icon: 'dronelightscout_16',
    kind: 'drone',
    size: 10,
  } as const;
  scatter(18, { ...drone, states: [11, 14] }, [44, 52, 9, 24_000], 3800);
  scatter(18, { ...drone, states: [13, 19] }, [50, 44, 9, 30_000], 3800);
  const fighter = {
    typeID: 23055,
    groupID: 1652,
    icon: 'fightersquad_16',
    kind: 'drone',
    size: 60,
  } as const;
  scatter(8, { ...fighter, states: [16] }, [56, 46, 8, 45_000], 2200);
  const wreck = { typeID: 26468, groupID: 186, kind: 'other', size: 70 } as const;
  scatter(16, { ...wreck, icon: 'wreck', states: [] }, [56, 46, 13, 55_000]);
  const bubble = {
    typeID: 12200,
    groupID: 361,
    icon: 'mobilewarpdisruptor',
    kind: 'other',
    size: 5000,
  } as const;
  scatter(3, { ...bubble, states: [] }, [58, 48, 12, 50_000]);
  const fort = {
    typeID: 35833,
    groupID: 1657,
    icon: 'citadellarge',
    kind: 'structure',
    size: 80000,
  } as const;
  scatter(1, { ...fort, states: [18] }, [82, 24, 1, 210_000]);
  scatter(
    1,
    { typeID: 16, groupID: 10, icon: 'stargate', kind: 'other', states: [], size: 15000 },
    [10, 18, 1, 34_000_000],
  );
  return objects;
}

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

/** 会战里锁定和攻击你的都从敌方舰船里挑 */
export function battleCombat(objects: readonly SampleObject[]): Combat {
  const ships = (state: number) =>
    objects.filter((item) => item.kind === 'ship' && item.states.includes(state));
  const every = (step: number, count: number) =>
    ships(13)
      .filter((_, index) => index % step === 0)
      .slice(0, count)
      .map((item) => item.id);
  return {
    locked: every(11, 4),
    damage: every(7, 5),
    broadcasting: ships(11)
      .slice(-1)
      .map((item) => item.id),
  };
}
