import {
  COMBAT_MODULES,
  ICE_MODULES,
  MINING_MODULES,
  TRAVEL_MODULES,
  type ShipModule,
} from './combat';
import { SAMPLES, SMALL_COMBAT, type Combat, type SampleObject, type Vec3 } from './samples';
import {
  BLUE,
  CORPMATE,
  CRIMINAL,
  ENEMY_MILITIA,
  FLEET,
  MILITIA,
  NEUTRAL,
  OUTLAW,
  RED,
  sceneKit,
  SUSPECT,
  WAR,
} from './sceneKit';
import { APPEARANCE_STATES, FILTER_ONLY_STATES } from './states';

/** 预览的场景：先选类别，再选一套。文字在 overview.preview.category 和 overview.preview.scene */
export const SCENE_CATEGORIES = {
  small: ['relations', 'allStates', 'gateCamp', 'blackOps', 'structures'],
  battle: ['fleets', 'capitals', 'siege', 'siegeAllSides'],
  ratting: ['anomaly', 'capitalRatting', 'deadspace', 'sleepers'],
  mining: ['belt', 'ice', 'moon', 'gas'],
  abyssal: ['triglavian', 'drifters', 'drones'],
  ess: ['mainBank', 'entrance', 'reserveBank'],
  territory: ['sovereignty', 'skyhook', 'starbase'],
  exploration: ['relicSite', 'wormholeRolling'],
  travel: ['highsecGate', 'jumpBridge', 'shipcaster'],
  hauling: ['freighterGank', 'jumpFreighter', 'undock'],
} as const;

export type SceneCategory = keyof typeof SCENE_CATEGORIES;
export type SceneID = (typeof SCENE_CATEGORIES)[SceneCategory][number];

export interface Scene {
  objects: SampleObject[];
  combat: Combat;
  /** 一开始选中的对象：游戏里只有指向或选中的对象才显示文字 */
  selected: string;
  modules: readonly ShipModule[];
}
/** 没有锁定目标的场景要写明一开始选中谁 */
type Draft = Pick<Scene, 'objects' | 'combat'> & Partial<Scene>;

/** 从一群里均匀挑几个 */
const pick = (ids: readonly string[], count: number) => {
  const step = Math.max(1, Math.floor(ids.length / count));
  return ids.filter((_, index) => index % step === 0).slice(0, count);
};

/** 零星几个对象，每种关系各一个 */
const relations = (): Draft => ({
  objects: structuredClone([...SAMPLES]),
  combat: structuredClone(SMALL_COMBAT),
});

/** 色标和背景的每一种状态各来一个，按默认的优先级由近到远排，用来挑颜色 */
function allStates(): Draft {
  const kit = sceneKit(13);
  const hulls = ['cerberus', 'drake', 'jaguar', 'megathron', 'catalyst', 'badger'] as const;
  const AGENT = 21;
  const ids = APPEARANCE_STATES.map((state, index) => {
    const at = [
      14 + (index % 6) * 14,
      14 + Math.floor(index / 6) * 22,
      2500 + index * 1500,
    ] as const;
    return state === AGENT
      ? kit.put('agent', at, { states: [state], neutral: true })
      : kit.put(hulls[index % hulls.length]!, at, { states: [state], corporation: 'DEMO' });
  });
  // 残骸的两种状态只能用来过滤
  FILTER_ONLY_STATES.forEach((state, index) =>
    kit.put('wreck', [70 + index * 14, 80, 40_000 + index * 1500], { states: [state] }),
  );
  return kit.finish({ locked: ids.slice(0, 1), damage: ids.slice(0, 1) });
}

/** 星门上拦截：两个泡泡、一艘刚跳进来的运输舰，还有来搅局的 */
function gateCamp(): Draft {
  const kit = sceneKit(11);
  kit.put('stargate', [50, 30, 14_000], { shipName: 'Port Vesper' });
  kit.put('bubble', [40, 42, 16_000]);
  kit.put('bubble', [62, 40, 19_000]);
  const own = kit.fleet({ sabre: 1, loki: 1, muninn: 2, basilisk: 1 }, FLEET, [30, 62, 9, 12_000]);
  kit.put('stiletto', [48, 60, 9000], CORPMATE);
  const hauler = kit.put('badger', [58, 34, 12_500], NEUTRAL);
  const pod = kit.put('capsule', [68, 52, 15_000], NEUTRAL);
  const foes = kit.fleet({ cerberus: 2, huginn: 1, jackdaw: 1 }, WAR, [78, 66, 7, 41_000]);
  kit.put('buzzard', [86, 22, 92_000], RED);
  kit.scatter(5, 'warrior', [55, 48, 8, 11_000], { states: [11, 14] });
  kit.scatter(4, 'wreck', [58, 52, 12, 14_000]);
  kit.put('planet', [10, 14, 6_200_000_000], { shipName: 'J100001 IV' });
  return kit.finish({
    locked: [hauler, pod, foes[0]!],
    damage: foes,
    broadcasting: own.slice(-1),
  });
}

/** 黑隐特勤舰带着隐形轰炸舰，从隐秘诱导跳到一艘刷怪航母旁边，炸弹已经出膛 */
function blackOps(): Draft {
  const kit = sceneKit(14);
  const prey = kit.put('thanatos', [58, 38, 18_000], WAR);
  kit.scatter(3, 'templar', [48, 48, 8, 12_000], { states: [13, 19] });
  kit.put('covertCyno', [44, 40, 15_000]);
  kit.put('proteus', [45, 41, 15_000], FLEET);
  const own = kit.fleet({ hound: 4, purifier: 3 }, FLEET, [34, 58, 9, 26_000]);
  kit.fleet({ sin: 1, widow: 1 }, FLEET, [30, 40, 7, 21_000]);
  kit.put('hyena', [52, 60, 16_500], FLEET);
  kit.scatter(3, 'bomb', [46, 52, 5, 13_000], { states: [11, 14] });
  // 来救人的
  const rescue = kit.fleet({ sabre: 1, loki: 1, basilisk: 1 }, WAR, [78, 58, 7, 48_000]);
  kit.scatter(3, 'angelBattleship', [70, 28, 7, 42_000]);
  kit.scatter(4, 'angelLargeWreck', [64, 50, 12, 33_000]);
  kit.put('planet', [10, 14, 5_100_000_000], { shipName: 'J100001 IV' });
  return kit.finish({
    locked: [prey, rescue[0]!],
    damage: [prey, ...rescue.slice(0, 2)],
    broadcasting: own.slice(-1),
  });
}

/** 几种建筑停在一起，敌我和状态各不相同，用来看建筑的文字 */
function structures(): Draft {
  const kit = sceneKit(12);
  const home = kit.put('fortizar', [32, 34, 21_000], {
    ...CORPMATE,
    shipName: 'J100001 - Home Port',
    structure: { docked: 34, state: 'vulnerable' },
  });
  kit.put('raitaru', [14, 58, 186_000], {
    ...BLUE,
    shipName: 'J100001 - Night Shift Works',
    structure: { docked: 3, state: 'vulnerable' },
  });
  kit.put('tatara', [84, 14, 312_000], {
    ...CORPMATE,
    shipName: 'J100001 - Slag Heap',
    structure: { docked: 0, state: 'reinforced' },
  });
  kit.put('astrahus', [72, 32, 164_000], {
    ...WAR,
    shipName: 'J100001 - Forward Camp',
    structure: { docked: 12, state: 'reinforced' },
  });
  kit.put('athanor', [54, 12, 420_000], {
    ...NEUTRAL,
    shipName: 'J100001 - Do Not Knock',
    structure: { docked: 1, state: 'vulnerable' },
  });
  kit.put('astrahus', [88, 60, 240_000], {
    ...RED,
    shipName: 'J100001 - Under New Management',
    structure: { docked: 0, state: 'anchoring' },
  });
  kit.fleet({ guardian: 1, legion: 1, ishtar: 1 }, FLEET, [38, 58, 8, 9000]);
  kit.put('charon', [24, 76, 6400], CORPMATE);
  const foe = kit.put('proteus', [64, 62, 27_000], WAR);
  kit.put('capsule', [50, 78, 3900], BLUE);
  return { ...kit.finish({ locked: [foe], damage: [foe] }), selected: home };
}

/** 两支舰队对射：两百多个对象挤在一起，看重叠时还认不认得出来 */
function fleets(): Draft {
  const kit = sceneKit(20);
  const own = kit.fleet(
    { muninn: 26, scimitar: 7, damnation: 2, sabre: 3, stiletto: 3, apostle: 2 },
    FLEET,
    [32, 62, 4.5, 24_000],
  );
  kit.fleet({ ferox: 18, guardian: 4, thanatos: 3 }, BLUE, [24, 40, 4, 31_000]);
  const foes = kit.fleet(
    { eagle: 34, guardian: 9, damnation: 2, flycatcher: 4, ares: 4 },
    WAR,
    [60, 38, 5, 34_000],
  );
  kit.fleet(
    { hurricane: 20, scimitar: 5, naglfar: 8, revelation: 4, avatar: 2 },
    RED,
    [70, 60, 4.5, 46_000],
  );
  // 看热闹的
  kit.fleet({ machariel: 5, capsule: 6, sabre: 1 }, NEUTRAL, [48, 50, 14, 90_000]);
  kit.scatter(18, 'warrior', [44, 52, 9, 24_000], { states: [11, 14] });
  kit.scatter(18, 'warrior', [50, 44, 9, 30_000], { states: [13, 19] });
  kit.scatter(8, 'templar', [56, 46, 8, 45_000], { states: [16] });
  kit.scatter(16, 'wreck', [56, 46, 13, 55_000]);
  kit.scatter(3, 'bubble', [58, 48, 12, 50_000]);
  kit.put('fortizar', [82, 24, 210_000], {
    ...RED,
    shipName: 'J100002 - Staging Two',
    structure: { docked: 186, state: 'vulnerable' },
  });
  kit.put('stargate', [10, 18, 34_000_000], { shipName: 'Port Vesper' });
  return kit.finish({
    locked: pick(foes, 4),
    damage: pick(foes.slice(1), 5),
    broadcasting: own.slice(-1),
  });
}

/** 旗舰混战：诱导开在对方脸上，双方的旗舰、护航、舰载机、无人机和残骸全搅在一团里，分不出阵线 */
function capitals(): Draft {
  const kit = sceneKit(21);
  const brawl = kit.cloud([1000, -1500, 3000], [15_000, 6500, 14_000]);
  const own = kit.form(
    {
      avatar: 4,
      aeon: 5,
      archon: 7,
      revelation: 14,
      bane: 3,
      monitor: 1,
      apostle: 6,
      onyx: 2,
      sabre: 3,
    },
    brawl,
    FLEET,
  );
  const foes = kit.form(
    {
      erebus: 5,
      nyx: 6,
      thanatos: 5,
      moros: 12,
      phoenix: 8,
      minokawa: 5,
      eagle: 10,
      basilisk: 3,
      flycatcher: 2,
    },
    brawl,
    WAR,
  );
  kit.form({ naglfar: 5, machariel: 6, scimitar: 3 }, brawl, BLUE);
  kit.form({ hound: 5, capsule: 7 }, brawl, NEUTRAL);
  kit.form({ templar: 16, warrior: 10 }, brawl, { states: [11, 14] });
  kit.form({ firbolg: 16, vespa: 10 }, brawl, { states: [13, 19] });
  kit.form({ tyrfing: 8 }, brawl, { states: [13, 19] });
  kit.form({ cyno: 3, cynoInhibitor: 2, bubble: 6, wreck: 18 }, brawl);
  kit.put('keepstar', [14, 12, 260_000], {
    ...CORPMATE,
    shipName: 'J100003 - Capital City',
    structure: { docked: 412, state: 'vulnerable' },
  });
  return kit.finish({
    locked: pick(foes, 3),
    damage: pick(foes.slice(1), 5),
    broadcasting: own.slice(4, 5),
  });
}

/** 守方：铁壁在正中，舰船贴着它的碰撞球面散开，前后上下都有 */
function garrison(kit: ReturnType<typeof sceneKit>, center: Vec3, radius: number) {
  const fort = kit.put(
    'fortizar',
    { place: center },
    {
      ...WAR,
      shipName: 'J100004 - Last Stand',
      structure: { docked: 57, state: 'vulnerable' },
    },
  );
  const surface = kit.shell(center, radius);
  const foes = kit.form(
    { machariel: 16, ferox: 18, scimitar: 7, sabre: 3, huginn: 3, naglfar: 4 },
    surface,
    WAR,
  );
  kit.form({ vespa: 12 }, surface, { states: [13, 19] });
  kit.form({ wreck: 8, capsule: 3 }, surface);
  return { fort, foes };
}

/** 建筑攻防，单路：攻方的舰队全从一边压上来 */
function siege(): Draft {
  const kit = sceneKit(22);
  const { fort, foes } = garrison(kit, [8000, -500, 11_000], 7000);
  const wing = kit.cloud([-6500, -1500, 0], [9500, 6000, 8000]);
  const own = kit.form(
    { megathron: 24, rokh: 10, guardian: 8, damnation: 2, stork: 2, falcon: 2, onyx: 1 },
    wing,
    FLEET,
  );
  kit.form({ drake: 14, osprey: 4, moros: 6 }, wing, BLUE);
  kit.form({ garde: 10 }, wing, { states: [11, 14] });
  // 冲在前面的无人机和两边之间的泡泡
  const front = kit.cloud([3000, -1000, 6000], [3500, 4500, 3500]);
  kit.form({ ogre: 10 }, front, { states: [11, 14] });
  kit.form({ bubble: 3, wreck: 6 }, front);
  return kit.finish({
    locked: [...pick(foes, 3), fort],
    damage: pick(foes.slice(1), 5),
    broadcasting: own.slice(-3, -2),
  });
}

/** 建筑攻防，多路：自己的舰队从左边进攻，盟友从右边和上方同时压过来 */
function siegeAllSides(): Draft {
  const kit = sceneKit(23);
  const { fort, foes } = garrison(kit, [3500, -1500, 9500], 5500);
  const left = kit.cloud([-7500, -4000, -1500], [6500, 4500, 6000]);
  const right = kit.cloud([15_500, -500, 10_000], [4000, 5000, 5500]);
  const above = kit.cloud([-4500, 8500, 12_000], [6000, 2500, 4000]);
  const own = kit.form({ muninn: 22, scimitar: 6, damnation: 2, sabre: 2, onyx: 1 }, left, FLEET);
  kit.form({ warrior: 8 }, left, { states: [11, 14] });
  kit.form({ megathron: 16, guardian: 5, falcon: 2 }, right, BLUE);
  kit.form({ garde: 8 }, right, { states: [16] });
  kit.form({ ishtar: 14, basilisk: 4, huginn: 1 }, above, CORPMATE);
  kit.form({ ogre: 8 }, above, { states: [12, 14] });
  return kit.finish({
    locked: [...pick(foes, 3), fort],
    damage: pick(foes.slice(1), 5),
    broadcasting: own.slice(-3, -2),
  });
}

/** 天使集团的战斗异常空间：伊什塔放出重型无人机，最远处是一艘主天使战列舰 */
function anomaly(): Draft {
  const kit = sceneKit(31);
  const big = [
    kit.put('dominationBattleship', [66, 28, 48_000]),
    ...kit.scatter(4, 'angelBattleship', [56, 36, 9, 42_000]),
    ...kit.scatter(2, 'angelGeneral', [60, 40, 9, 45_000]),
  ];
  kit.scatter(4, 'angelBattlecruiser', [48, 44, 9, 34_000]);
  kit.scatter(4, 'angelCruiser', [44, 54, 10, 26_000]);
  const small = [
    ...kit.scatter(3, 'angelFrigate', [40, 60, 10, 14_000]),
    ...kit.scatter(3, 'angelRaider', [52, 62, 10, 16_000]),
  ];
  kit.scatter(5, 'ogre', [56, 40, 4, 40_000], { states: [12, 14] });
  kit.put('ishtar', [24, 66, 9000], FLEET);
  kit.put('tractorUnit', [32, 74, 5200], { states: [12, 14] });
  kit.scatter(5, 'angelLargeWreck', [54, 46, 13, 38_000]);
  kit.scatter(6, 'angelSmallWreck', [44, 62, 13, 20_000], { states: [36, 37] });
  kit.scatter(5, 'veldspar', [76, 66, 10, 60_000]);
  return kit.finish({ locked: [big[0]!, small[0]!, big[1]!], damage: big });
}

/** 旗舰刷怪：古斯塔斯无畏舰出现，附近还有人赶来 */
function capitalRatting(): Draft {
  const kit = sceneKit(32);
  const dread = kit.put('guristasDreadnought', [62, 26, 55_000]);
  const big = [
    ...kit.scatter(6, 'guristasBattleship', [56, 40, 9, 46_000]),
    ...kit.scatter(2, 'dreadGuristasBattleship', [66, 44, 8, 50_000]),
  ];
  kit.scatter(4, 'guristasBattlecruiser', [48, 48, 9, 36_000]);
  kit.scatter(4, 'guristasCruiser', [44, 56, 9, 30_000]);
  kit.scatter(3, 'guristasDestroyer', [52, 60, 9, 22_000]);
  kit.scatter(5, 'guristasFrigate', [42, 64, 9, 18_000]);
  kit.put('thanatos', [18, 60, 24_000], CORPMATE);
  kit.scatter(3, 'firbolg', [54, 42, 5, 44_000], { states: [12, 14] });
  kit.put('paladin', [28, 74, 7800], FLEET);
  kit.put('depot', [34, 80, 3600], { states: [12, 14] });
  kit.scatter(3, 'salvageDrone', [48, 62, 6, 24_000], { states: [12, 14] });
  kit.scatter(5, 'guristasLargeWreck', [54, 48, 13, 42_000]);
  kit.scatter(5, 'guristasMediumWreck', [46, 60, 13, 28_000], { states: [36, 37] });
  kit.put('stiletto', [84, 24, 130_000], WAR);
  kit.put('loki', [88, 40, 142_000], WAR);
  return kit.finish({ locked: [dread, ...big.slice(0, 2)], damage: [dread, ...big] });
}

/** 萨沙的死亡空间：碉堡和岗哨炮守着通往下一间的加速轨道 */
function deadspace(): Draft {
  const kit = sceneKit(34);
  kit.put('accelerationGate', [24, 24, 52_000]);
  kit.put('sanshaBunker', [58, 26, 46_000]);
  const boss = kit.put('centusOverlord', [62, 34, 41_000]);
  const big = kit.scatter(3, 'centusSlaveLord', [66, 42, 9, 38_000]);
  kit.scatter(2, 'centatisSpecter', [54, 44, 8, 31_000]);
  kit.scatter(4, 'centumSlaughterer', [50, 50, 10, 24_000]);
  const small = kit.scatter(4, 'centiiButcher', [44, 60, 10, 11_000]);
  kit.scatter(2, 'centiiEnslaver', [52, 66, 8, 9000]);
  kit.scatter(4, 'sanshaSentry', [58, 30, 12, 43_000]);
  kit.put('sanshaNeutSentry', [70, 28, 47_000]);
  kit.scatter(5, 'hammerhead', [46, 56, 5, 12_000], { states: [12, 14] });
  kit.put('tractorUnit', [32, 72, 3200], { states: [12, 14] });
  kit.put('wreck', [38, 64, 7000], { states: [36] });
  return kit.finish({ locked: [small[0]!, small[1]!, boss], damage: [boss, ...big] });
}

/** 虫洞里打冬眠者：流浪者战列舰也来了 */
function sleepers(): Draft {
  const kit = sceneKit(33);
  const big = [
    kit.put('drifter', [64, 30, 52_000]),
    ...kit.scatter(3, 'sleepless', [56, 38, 8, 46_000]),
    ...kit.scatter(2, 'sleeplessDefender', [62, 48, 8, 44_000]),
  ];
  const middle = [
    ...kit.scatter(3, 'awakened', [48, 46, 9, 30_000]),
    ...kit.scatter(2, 'awakenedSentinel', [52, 56, 9, 32_000]),
  ];
  kit.scatter(3, 'emergent', [42, 60, 9, 16_000]);
  kit.scatter(2, 'emergentKeeper', [50, 66, 9, 18_000]);
  const own = kit.fleet({ loki: 2, legion: 1, guardian: 2 }, FLEET, [24, 62, 7, 11_000]);
  kit.scatter(4, 'sleeperLargeWreck', [56, 50, 13, 40_000]);
  kit.scatter(4, 'gas320', [80, 64, 8, 38_000]);
  kit.put('wormhole', [12, 22, 88_000]);
  kit.put('buzzard', [88, 20, 120_000], NEUTRAL);
  return kit.finish({
    locked: [middle[0]!, big[0]!, big[1]!],
    damage: big,
    broadcasting: own.slice(-1),
  });
}

/** 高安小行星带：逆戟鲸带队，旁边有海盗和来自爆的驱逐舰 */
function belt(): Draft {
  const kit = sceneKit(41);
  const rocks = [
    kit.put('veldspar', [44, 36, 11_000]),
    kit.put('scordite', [52, 44, 12_500]),
    ...kit.scatter(9, 'veldspar', [48, 40, 14, 18_000]),
  ];
  kit.scatter(6, 'scordite', [60, 34, 13, 24_000]);
  kit.scatter(5, 'pyroxeres', [38, 30, 13, 26_000]);
  kit.put('orca', [26, 62, 4200], FLEET);
  const own = kit.fleet({ hulk: 2, mackinaw: 1, retriever: 2 }, FLEET, [36, 60, 8, 7000]);
  kit.put('venture', [66, 62, 15_000], NEUTRAL);
  kit.put('covetor', [74, 52, 19_000], NEUTRAL);
  kit.scatter(10, 'miningDrone', [44, 50, 7, 9000], { states: [11, 14] });
  kit.put('jetcan', [30, 72, 2100], { states: [12, 14] });
  kit.put('jetcan', [72, 60, 17_500], { states: [48] });
  const rats = kit.scatter(2, 'guristasFrigate', [64, 70, 6, 16_000]);
  const gankers = kit.fleet({ catalyst: 3 }, CRIMINAL, [82, 34, 5, 31_000]);
  kit.put('badger', [16, 76, 6800], SUSPECT);
  return {
    ...kit.finish({
      locked: rocks.slice(0, 2),
      damage: [...gankers, ...rats],
      broadcasting: own.slice(0, 1),
    }),
    modules: MINING_MODULES,
  };
}

/** 冰矿：几家人抢同一堆冰 */
function ice(): Draft {
  const kit = sceneKit(42);
  const rock = kit.put('whiteGlaze', [46, 38, 13_000]);
  kit.scatter(6, 'whiteGlaze', [48, 38, 12, 24_000]);
  kit.scatter(4, 'glacialMass', [60, 32, 11, 32_000]);
  kit.scatter(2, 'darkGlitter', [36, 28, 9, 36_000]);
  kit.put('porpoise', [24, 64, 5100], FLEET);
  kit.fleet({ mackinaw: 3, skiff: 1 }, FLEET, [34, 60, 8, 8000]);
  kit.fleet({ mackinaw: 3, retriever: 4 }, NEUTRAL, [68, 54, 9, 21_000]);
  kit.fleet({ skiff: 2, orca: 1 }, BLUE, [54, 66, 7, 14_000]);
  kit.scatter(8, 'iceDrone', [44, 48, 6, 11_000], { states: [11, 14] });
  kit.scatter(4, 'shieldBot', [30, 64, 5, 6500], { states: [11, 14] });
  kit.put('charon', [14, 44, 2400], CORPMATE);
  kit.put('raitaru', [86, 18, 240_000], {
    ...BLUE,
    shipName: 'J100005 - Ice Box',
    structure: { docked: 9, state: 'vulnerable' },
  });
  return { ...kit.finish({ locked: [rock] }), modules: ICE_MODULES };
}

/** 卫星矿：精炼厂旁边刚炸开的矿带，长须鲸放出采掘者 */
function moon(): Draft {
  const kit = sceneKit(43);
  const rocks = [
    kit.put('shiningMonazite', [50, 40, 12_000]),
    kit.put('monazite', [58, 46, 14_000]),
    ...kit.scatter(5, 'monazite', [54, 42, 11, 22_000]),
    ...kit.scatter(3, 'shiningMonazite', [60, 34, 10, 26_000]),
  ];
  kit.scatter(7, 'zeolites', [44, 34, 13, 28_000]);
  kit.scatter(7, 'bitumens', [66, 48, 12, 30_000]);
  kit.put('athanor', [24, 26, 34_000], {
    ...CORPMATE,
    shipName: 'J100006 - Moon Shine',
    structure: { docked: 16, state: 'vulnerable' },
  });
  kit.put('rorqual', [26, 58, 6200], FLEET);
  kit.scatter(5, 'excavator', [46, 46, 6, 10_000], { states: [11, 14] });
  const own = kit.fleet({ hulk: 5, covetor: 3 }, FLEET, [38, 60, 8, 8500]);
  kit.scatter(15, 'miningDrone', [48, 50, 8, 11_000], { states: [11, 14] });
  kit.put('guardian', [20, 74, 5000], CORPMATE);
  kit.put('prospect', [84, 64, 48_000], RED);
  kit.put('planet', [90, 14, 380_000_000], { shipName: 'J100001 IV' });
  return {
    ...kit.finish({ locked: rocks.slice(0, 2), broadcasting: own.slice(0, 1) }),
    modules: MINING_MODULES,
  };
}

/** 采气：云团之间有几艘采矿护卫舰，隐形轰炸舰盯上了他们 */
function gas(): Draft {
  const kit = sceneKit(44);
  kit.scatter(6, 'gas320', [50, 42, 13, 16_000]);
  kit.scatter(4, 'gasAmber', [62, 36, 12, 28_000]);
  kit.fleet({ prospect: 2, venture: 3 }, FLEET, [38, 56, 9, 5200]);
  kit.put('depot', [28, 72, 4400], { states: [12, 14] });
  const rats = kit.scatter(2, 'emergent', [66, 58, 7, 21_000]);
  kit.put('awakened', [70, 48, 26_000]);
  const bomber = kit.put('hound', [82, 30, 33_000], WAR);
  kit.put('proteus', [84, 44, 29_000], WAR);
  kit.put('wormhole', [12, 24, 96_000]);
  return kit.finish({ locked: [bomber, rats[0]!], damage: [bomber, ...rats] });
}

/** 深渊里每个房间都有贮藏和通往下一间的导管 */
function pocket(kit: ReturnType<typeof sceneKit>, conduit: 'transferConduit' | 'originConduit') {
  kit.put(conduit, [22, 26, 32_000]);
  kit.put('cache', [46, 24, 27_000]);
}

/** 三神裔舰船，近处的护卫舰缠着你 */
function triglavian(): Draft {
  const kit = sceneKit(51);
  pocket(kit, 'transferConduit');
  const big = [
    kit.put('renewingLeshak', [64, 32, 38_000]),
    kit.put('strikingLeshak', [70, 44, 41_000]),
    ...kit.scatter(2, 'harrowingVedmak', [56, 46, 8, 29_000]),
    kit.put('starvingVedmak', [50, 38, 31_000]),
  ];
  kit.scatter(2, 'starvingDamavik', [44, 56, 8, 14_000]);
  const webs = kit.scatter(2, 'tanglingDamavik', [54, 62, 8, 12_000]);
  kit.put('ghostingDamavik', [62, 60, 17_000]);
  kit.scatter(5, 'hammerhead', [48, 52, 4, 13_000], { states: [12, 14] });
  kit.scatter(3, 'triglavianSmallWreck', [44, 66, 12, 16_000]);
  kit.put('suppressor', [80, 26, 49_000]);
  return kit.finish({ locked: [...webs, big[0]!], damage: big });
}

/** 三艘护卫舰一起进的深渊，遇到流浪者和冬眠者 */
function drifters(): Draft {
  const kit = sceneKit(52);
  pocket(kit, 'transferConduit');
  const big = [
    kit.put('drifterFoothold', [62, 34, 34_000]),
    ...kit.scatter(2, 'drifterEntangler', [56, 46, 7, 24_000]),
    kit.put('lucidDeepwatcher', [72, 40, 42_000]),
  ];
  kit.scatter(2, 'lucidWatchman', [64, 54, 7, 28_000]);
  const small = kit.scatter(3, 'lucidEscort', [48, 58, 8, 15_000]);
  kit.scatter(2, 'ephialtes', [54, 66, 8, 13_000]);
  const own = kit.fleet({ hawk: 1, retribution: 1 }, FLEET, [32, 62, 6, 6000]);
  kit.scatter(2, 'wreck', [48, 68, 10, 14_000]);
  return kit.finish({
    locked: [big[1]!, small[0]!, big[0]!],
    damage: big,
    broadcasting: own.slice(0, 1),
  });
}

/** 最后一间：一大群自由无人机围着主宰 */
function drones(): Draft {
  const kit = sceneKit(53);
  pocket(kit, 'originConduit');
  const boss = kit.put('overmind', [66, 34, 36_000]);
  const swarm = kit.scatter(4, 'sparkneedle', [50, 52, 9, 13_000]);
  const webs = kit.scatter(3, 'snarecaster', [56, 60, 9, 15_000]);
  kit.scatter(2, 'plateforger', [62, 50, 8, 22_000]);
  const middle = kit.scatter(3, 'embergrip', [58, 44, 8, 25_000]);
  kit.put('jaguar', [30, 64, 5200], FLEET);
  kit.scatter(4, 'wreck', [50, 64, 12, 15_000]);
  return kit.finish({ locked: [webs[0]!, swarm[0]!, boss], damage: [boss, ...middle] });
}

/** 有人在偷主赏金池，守方刚进来一艘 */
function mainBank(): Draft {
  const kit = sceneKit(61);
  kit.put('ess', [52, 36, 21_000]);
  const thieves = [
    kit.put('loki', [58, 40, 24_000], WAR),
    kit.put('jackdaw', [48, 44, 17_500], WAR),
  ];
  kit.put('gila', [30, 62, 6800], FLEET);
  kit.scatter(2, 'hammerhead', [50, 50, 5, 15_000], { states: [12, 14] });
  kit.put('wreck', [66, 64, 31_000]);
  return kit.finish({ locked: thieves, damage: thieves });
}

/** 监测装置外面的加速轨道，两边都在等 */
function entrance(): Draft {
  const kit = sceneKit(62);
  kit.put('accelerationGate', [48, 32, 9000]);
  const foes = kit.fleet({ cerberus: 3, scimitar: 1, svipul: 2 }, WAR, [66, 44, 7, 32_000]);
  const own = kit.fleet({ ishtar: 3, guardian: 2, svipul: 1 }, FLEET, [30, 60, 7, 8000]);
  kit.put('sabre', [56, 58, 14_000], FLEET);
  kit.put('bubble', [52, 46, 13_000]);
  kit.put('malediction', [78, 26, 68_000], RED);
  kit.scatter(10, 'warrior', [50, 52, 8, 16_000], { states: [11, 14] });
  kit.scatter(3, 'wreck', [58, 62, 9, 24_000]);
  kit.put('planet', [90, 16, 4_800_000_000], { shipName: 'J100001 IV' });
  return kit.finish({
    locked: pick(foes, 3),
    damage: foes.slice(0, 4),
    broadcasting: own.slice(-2, -1),
  });
}

/** 储备赏金池一打开，整个星域都会收到通知，几方人马都来了 */
function reserveBank(): Draft {
  const kit = sceneKit(63);
  kit.put('ess', [50, 34, 26_000]);
  const own = kit.fleet({ muninn: 9, scimitar: 3, huginn: 1 }, FLEET, [30, 58, 6, 15_000]);
  const foes = kit.fleet({ eagle: 10, basilisk: 3, falcon: 1 }, WAR, [66, 46, 6, 36_000]);
  kit.fleet({ hurricane: 6, osprey: 2 }, RED, [54, 68, 6, 44_000]);
  kit.fleet({ gila: 2, capsule: 2 }, NEUTRAL, [78, 24, 6, 82_000]);
  kit.scatter(10, 'hammerhead', [48, 50, 8, 22_000], { states: [13, 19] });
  kit.scatter(7, 'wreck', [52, 48, 12, 30_000]);
  return kit.finish({
    locked: pick(foes, 3),
    damage: pick(foes.slice(1), 5),
    broadcasting: own.slice(-1),
  });
}

/** 主权争夺：指挥节点散在各处，小型舰船在上面读条，对面过来打断 */
function sovereignty(): Draft {
  const kit = sceneKit(91);
  const node = kit.put('commandNode', [48, 40, 18_000]);
  kit.put('sovHub', [18, 20, 290_000], { ...WAR, shipName: 'J100009' });
  kit.put('cynoJammer', [84, 18, 410_000], {
    ...WAR,
    shipName: 'J100009 - No Entry',
    structure: { state: 'vulnerable' },
  });
  kit.put('jumpUnit', [38, 50, 14_000], { states: [11, 14] });
  const own = kit.fleet({ hawk: 3, kirin: 2, svipul: 2, hyena: 1 }, FLEET, [34, 58, 9, 12_000]);
  const foes = kit.fleet({ jaguar: 3, jackdaw: 2, kirin: 1, sabre: 1 }, WAR, [64, 50, 8, 31_000]);
  kit.put('stiletto', [54, 30, 24_000], BLUE);
  kit.scatter(6, 'warrior', [50, 48, 8, 17_000], { states: [13, 19] });
  kit.scatter(4, 'wreck', [56, 60, 11, 22_000]);
  kit.put('stargate', [90, 60, 330_000_000_000], { shipName: 'J100008' });
  kit.put('star', [8, 60, 1_200_000_000_000], { shipName: 'J100009 - Star' });
  return kit.finish({
    locked: [...pick(foes, 2), node],
    damage: foes.slice(0, 4),
    broadcasting: own.slice(0, 1),
  });
}

/** 天钩：有人来偷试剂，旁边还有海关办公室和雇佣兵巢穴 */
function skyhook(): Draft {
  const kit = sceneKit(92);
  kit.put('planet', [50, 8, 31_000_000], { shipName: 'J100001 III' });
  kit.put('skyhook', [46, 30, 34_000], { ...CORPMATE, shipName: 'J100001 III - Skyhook' });
  const silo = kit.put('reagentSilo', [54, 36, 27_000], CORPMATE);
  kit.put('customsOffice', [16, 24, 210_000], {
    ...CORPMATE,
    shipName: 'J100001 III - Customs Office',
  });
  kit.put('mercenaryDen', [84, 28, 160_000], NEUTRAL);
  const thieves = kit.fleet({ legion: 1, cerberus: 2, sabre: 1 }, RED, [62, 46, 7, 24_000]);
  kit.put('crane', [56, 42, 25_500], RED);
  const own = kit.fleet({ ishtar: 2, svipul: 1, scimitar: 1 }, FLEET, [32, 60, 8, 9000]);
  kit.scatter(5, 'hammerhead', [50, 54, 6, 15_000], { states: [11, 14] });
  kit.scatter(2, 'wreck', [58, 64, 9, 18_000]);
  return {
    ...kit.finish({ locked: pick(thieves, 2), damage: thieves, broadcasting: own.slice(-1) }),
    selected: silo,
  };
}

/** 打母星：控制塔、炮台和机库都立在卫星旁边，无畏舰已经架好 */
function starbase(): Draft {
  const kit = sceneKit(93);
  kit.put('moon', [82, 10, 9_400_000], { shipName: 'J100002 VI - Moon 3' });
  const tower = kit.put('controlTower', [56, 30, 42_000], WAR);
  kit.scatter(6, 'artillery', [56, 32, 12, 33_000], WAR);
  kit.scatter(3, 'scramBattery', [58, 34, 12, 34_000], WAR);
  kit.put('hangarArray', [60, 26, 44_000], WAR);
  kit.put('shipArray', [52, 26, 45_000], WAR);
  const dreads = kit.fleet({ naglfar: 4, revelation: 3, bane: 1 }, FLEET, [30, 56, 8, 7000]);
  kit.fleet({ guardian: 3, onyx: 1, monitor: 1 }, FLEET, [24, 66, 8, 9000]);
  kit.put('cynoInhibitor', [42, 60, 11_000], { states: [11, 14] });
  kit.put('bubble', [48, 50, 19_000]);
  const foes = kit.fleet({ thanatos: 1, hurricane: 3, scimitar: 1 }, WAR, [70, 52, 7, 39_000]);
  kit.scatter(4, 'templar', [50, 54, 8, 21_000], { states: [13, 19] });
  kit.scatter(3, 'wreck', [56, 62, 10, 27_000]);
  return kit.finish({
    locked: [foes[0]!, foes[1]!, tower],
    damage: foes,
    broadcasting: dreads.slice(0, 1),
  });
}

/** 遗迹地点：几个货柜有没打开的、打开的和拿空的，附近有人盯上了你 */
function relicSite(): Draft {
  const kit = sceneKit(94);
  const target = kit.put('sanshaRubble', [50, 42, 4600]);
  kit.scatter(2, 'sanshaRemains', [60, 36, 12, 21_000]);
  kit.put('sanshaRubble', [70, 50, 28_000]);
  kit.put('sanshaDebris', [40, 52, 6200]);
  kit.scatter(2, 'sanshaShard', [32, 44, 12, 17_000]);
  kit.put('scanInhibitor', [36, 68, 5400], { states: [12, 14] });
  kit.put('buzzard', [66, 60, 24_000], NEUTRAL);
  kit.put('loki', [78, 34, 31_000], RED);
  kit.put('stargate', [12, 18, 480_000_000_000], { shipName: 'J100008' });
  kit.put('star', [90, 14, 1_300_000_000_000], { shipName: 'J100001 - Star' });
  return { ...kit.finish({ locked: [target] }), modules: TRAVEL_MODULES };
}

/** 压虫洞：战列舰来回跳把洞压塌，扫描探针已经围过来 */
function wormholeRolling(): Draft {
  const kit = sceneKit(95);
  const hole = kit.put('wormhole', [50, 32, 3100]);
  const own = kit.fleet({ megathron: 3, onyx: 1, guardian: 1 }, FLEET, [40, 50, 9, 6800]);
  kit.put('phoenix', [34, 40, 5200], FLEET);
  kit.scatter(6, 'scannerProbe', [52, 24, 14, 61_000]);
  kit.put('depot', [24, 70, 11_000], { states: [12, 14] });
  kit.put('bubble', [56, 40, 5900]);
  const foes = kit.fleet({ legion: 2, proteus: 1, sabre: 1 }, WAR, [68, 48, 7, 14_000]);
  kit.put('buzzard', [84, 22, 46_000], RED);
  kit.scatter(2, 'wreck', [60, 62, 9, 12_000]);
  return {
    ...kit.finish({ locked: pick(foes, 2), damage: foes, broadcasting: own.slice(-1) }),
    selected: hole,
  };
}

/** 高安赶路：星门边人来人往，统合部在场，交战军团的人混在里面等着 */
function highsecGate(): Draft {
  const kit = sceneKit(71);
  const gate = kit.put('stargate', [56, 32, 14_000], { shipName: 'Port Vesper' });
  kit.put('station', [14, 20, 41_000_000], { shipName: 'Amberfall VII - Vesper Trade Tower' });
  kit.put('star', [90, 12, 1_900_000_000_000], { shipName: 'Amberfall - Star' });
  kit.fleet(
    { tayra: 2, charon: 1, leopard: 2, gila: 1, venture: 1, drake: 1 },
    NEUTRAL,
    [50, 48, 13, 15_000],
  );
  kit.fleet({ obelisk: 1 }, BLUE, [40, 40, 6, 21_000]);
  const foes = kit.fleet({ tornado: 1, svipul: 1, proteus: 1 }, WAR, [70, 48, 6, 19_000]);
  kit.put('loki', [76, 64, 32_000], SUSPECT);
  kit.put('concordBattleship', [36, 26, 26_000], { neutral: true });
  kit.scatter(2, 'concordCruiser', [38, 32, 5, 24_000], { neutral: true });
  kit.scatter(3, 'concordFrigate', [42, 28, 6, 23_000], { neutral: true });
  kit.put('wreck', [62, 66, 12_000]);
  return {
    ...kit.finish({ damage: foes.slice(0, 1) }),
    selected: gate,
    modules: TRAVEL_MODULES,
  };
}

/** 00 赶路：自己联盟的跳桥前，敌方拦截舰先到了一步 */
function jumpBridge(): Draft {
  const kit = sceneKit(72);
  const bridge = kit.put('jumpBridge', [54, 34, 9000], {
    ...CORPMATE,
    shipName: 'J100007 » J100008 - Fast Lane',
    structure: { state: 'vulnerable' },
  });
  kit.put('fortizar', [20, 18, 480_000], {
    ...BLUE,
    shipName: 'J100007 - Halfway House',
    structure: { docked: 21, state: 'vulnerable' },
  });
  kit.put('stargate', [86, 22, 610_000_000_000], { shipName: 'J100009' });
  kit.put('star', [8, 60, 1_300_000_000_000], { shipName: 'J100007 - Star' });
  const own = kit.fleet({ ishtar: 3, scimitar: 1, sabre: 1 }, FLEET, [34, 58, 8, 7000]);
  kit.fleet({ crane: 1, capsule: 1 }, CORPMATE, [44, 46, 7, 8000]);
  kit.fleet({ thanatos: 1, machariel: 1 }, BLUE, [28, 40, 7, 26_000]);
  const foes = kit.fleet({ ares: 1, flycatcher: 1, hound: 2 }, RED, [70, 52, 7, 28_000]);
  kit.put('bubble', [62, 44, 17_000]);
  kit.scatter(3, 'wreck', [60, 62, 10, 20_000]);
  return {
    ...kit.finish({ damage: foes.slice(0, 2), broadcasting: own.slice(-1) }),
    selected: bridge,
    modules: TRAVEL_MODULES,
  };
}

/** 低安赶路：舰船弹射台前等着发射的国民卫队，敌对国民卫队和海盗盯着他们 */
function shipcaster(): Draft {
  const kit = sceneKit(73);
  const launcher = kit.put('shipcaster', [52, 30, 12_000]);
  kit.put('stargate', [16, 16, 870_000_000_000], { shipName: 'Gray Hollow' });
  kit.put('station', [84, 16, 190_000_000], { shipName: 'Coldharbor II - State War Academy' });
  kit.put('star', [6, 44, 1_100_000_000_000], { shipName: 'Coldharbor - Star' });
  const own = kit.fleet(
    { hawk: 2, stork: 1, jackdaw: 1 },
    { ...MILITIA, states: [11, 45] },
    [34, 58, 8, 6500],
  );
  kit.fleet({ hawk: 1, catalyst: 2, cerberus: 1, badger: 1 }, MILITIA, [48, 46, 9, 9500]);
  const foes = kit.fleet(
    { retribution: 1, catalyst: 2, ishtar: 1 },
    ENEMY_MILITIA,
    [70, 48, 7, 27_000],
  );
  kit.fleet({ svipul: 1, machariel: 1 }, OUTLAW, [80, 66, 6, 46_000]);
  kit.scatter(5, 'hammerhead', [54, 50, 6, 13_000], { states: [44] });
  kit.scatter(4, 'wreck', [58, 62, 11, 15_000]);
  return {
    ...kit.finish({ damage: foes.slice(0, 3), broadcasting: own.slice(0, 1) }),
    selected: launcher,
    modules: TRAVEL_MODULES,
  };
}

/** 高安货舰遭自爆：你在护航，一艘马克瑞在撞货舰，一群驱逐舰已经开火，统合部刚到 */
function freighterGank(): Draft {
  const kit = sceneKit(81);
  const freighter = kit.put('charon', [44, 44, 6200], FLEET);
  kit.put('machariel', [50, 38, 6800], NEUTRAL);
  const gankers = [
    ...kit.fleet({ talos: 3 }, CRIMINAL, [64, 48, 6, 17_000]),
    ...kit.fleet({ catalyst: 14 }, CRIMINAL, [54, 50, 8, 9500]),
  ];
  kit.put('guardian', [30, 60, 5200], FLEET);
  kit.put('badger', [76, 62, 24_000], SUSPECT);
  kit.fleet({ tayra: 1, venture: 1, leopard: 1 }, NEUTRAL, [30, 32, 9, 38_000]);
  kit.scatter(2, 'concordBattleship', [66, 32, 6, 21_000], { neutral: true });
  kit.scatter(3, 'concordCruiser', [62, 36, 7, 18_000], { neutral: true });
  kit.scatter(4, 'concordFrigate', [58, 40, 7, 15_000], { neutral: true });
  kit.scatter(4, 'wreck', [56, 58, 8, 11_000]);
  kit.scatter(3, 'capsule', [58, 56, 8, 12_000], CRIMINAL);
  kit.put('stargate', [18, 18, 46_000], { shipName: 'Port Vesper' });
  kit.put('star', [90, 14, 1_700_000_000_000], { shipName: 'Amberfall - Star' });
  return kit.finish({
    locked: [gankers[0]!, gankers[3]!],
    damage: gankers,
    broadcasting: [freighter],
  });
}

/** 低安跳货：工业诱导开在自己的空堡边上，跳货刚落地，有人扑过来 */
function jumpFreighter(): Draft {
  const kit = sceneKit(82);
  const home = kit.put('astrahus', [40, 34, 4800], {
    ...CORPMATE,
    shipName: 'Gray Hollow - Loading Dock',
    structure: { docked: 5, state: 'vulnerable' },
  });
  kit.put('industrialCyno', [48, 44, 5600]);
  kit.put('prospect', [47, 45, 5600], CORPMATE);
  const own = kit.fleet({ rhea: 1, anshar: 1 }, FLEET, [54, 48, 5, 6400]);
  kit.put('scimitar', [30, 58, 7200], FLEET);
  const foes = kit.fleet({ proteus: 1, hound: 2, svipul: 1 }, RED, [72, 50, 7, 34_000]);
  kit.put('buzzard', [84, 28, 150_000], OUTLAW);
  kit.put('stargate', [12, 20, 720_000_000_000], { shipName: 'Coldharbor' });
  kit.put('station', [88, 14, 96_000_000], { shipName: 'Gray Hollow V - Ore Processing' });
  kit.put('star', [8, 70, 1_500_000_000_000], { shipName: 'Gray Hollow - Star' });
  return {
    ...kit.finish({ damage: foes.slice(0, 2), broadcasting: own.slice(0, 1) }),
    selected: home,
    modules: TRAVEL_MODULES,
  };
}

/** 运货出站：空间站门口停满了船，交战军团的人和岗哨无人机守在外面 */
function undock(): Draft {
  const kit = sceneKit(83);
  const station = kit.put('station', [40, 32, 1800], {
    shipName: 'Amberfall VII - Vesper Trade Tower',
  });
  kit.fleet({ bustard: 1, crane: 1 }, FLEET, [46, 52, 5, 2600]);
  kit.fleet({ mastodon: 1, obelisk: 1 }, CORPMATE, [36, 56, 6, 3400]);
  kit.fleet(
    { tayra: 2, badger: 2, charon: 1, rhea: 1, orca: 1, megathron: 1, leopard: 1, capsule: 2 },
    NEUTRAL,
    [48, 46, 12, 5200],
  );
  const foes = kit.fleet({ tornado: 2, legion: 1, guardian: 1 }, WAR, [70, 52, 6, 24_000]);
  kit.scatter(5, 'garde', [68, 56, 4, 23_000], { states: [13, 19] });
  kit.put('stork', [78, 34, 31_000], SUSPECT);
  kit.scatter(3, 'jetcan', [56, 66, 8, 7800], { states: [48] });
  kit.put('stargate', [14, 16, 540_000_000_000], { shipName: 'Port Vesper' });
  kit.put('star', [90, 12, 1_900_000_000_000], { shipName: 'Amberfall - Star' });
  return { ...kit.finish({ damage: foes }), selected: station, modules: TRAVEL_MODULES };
}

const DRAFTS: Record<SceneID, () => Draft> = {
  relations,
  allStates,
  gateCamp,
  blackOps,
  structures,
  fleets,
  capitals,
  siege,
  siegeAllSides,
  anomaly,
  capitalRatting,
  deadspace,
  sleepers,
  belt,
  ice,
  moon,
  gas,
  triglavian,
  drifters,
  drones,
  mainBank,
  entrance,
  reserveBank,
  sovereignty,
  skyhook,
  starbase,
  relicSite,
  wormholeRolling,
  highsecGate,
  jumpBridge,
  shipcaster,
  freighterGank,
  jumpFreighter,
  undock,
};
export const SCENE_IDS = Object.keys(DRAFTS) as SceneID[];

export function buildScene(id: SceneID): Scene {
  const draft = DRAFTS[id]();
  return {
    modules: COMBAT_MODULES,
    selected: draft.combat.locked[0]!,
    ...draft,
    // 对你伤害最高的最多显示五个
    combat: { ...draft.combat, damage: draft.combat.damage.slice(0, 5) },
  };
}
