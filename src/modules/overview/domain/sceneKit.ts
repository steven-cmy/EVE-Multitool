import type { Combat, SampleObject, Vec3 } from './samples';
import { SAMPLE_TYPES, type SampleTypeKey } from './sampleTypes';

const FIRST = ['Ada', 'Bran', 'Cato', 'Dax', 'Edda', 'Finn', 'Gwen', 'Hale', 'Iris', 'Joss'];
const LAST = ['Voss', 'Okoye', 'Lindqvist', 'Mercer', 'Quill', 'Arroyo', 'Tarrant', 'Sorokin'];

/** 一方人员的状态、军团和联盟 */
export type Side = Pick<SampleObject, 'states' | 'corporation' | 'alliance'>;
export const FLEET: Side = { states: [11, 14], corporation: 'HOME', alliance: 'ALLY' };
export const CORPMATE: Side = { states: [12, 14], corporation: 'HOME', alliance: 'ALLY' };
export const BLUE: Side = { states: [16], corporation: 'PALS', alliance: 'FRND' };
export const WAR: Side = { states: [13, 19], corporation: 'WAR', alliance: 'FOES' };
export const RED: Side = { states: [18], corporation: 'GRIM', alliance: 'RIVL' };
export const NEUTRAL: Side = { states: [48], corporation: 'NEWB' };
export const SUSPECT: Side = { states: [50, 48], corporation: 'ROCK' };
export const CRIMINAL: Side = { states: [51, 9, 48], corporation: 'SOLO' };
export const MILITIA: Side = { states: [45], corporation: 'STPR' };
export const ENEMY_MILITIA: Side = { states: [44], corporation: 'FDUN' };
export const OUTLAW: Side = { states: [9], corporation: 'PIRA' };

/** 一群对象的中心和散开程度（画面百分比）、到你的距离（米） */
export type Area = readonly [x: number, y: number, spread: number, distance: number];

/** 每次给出一个太空位置，见 SampleObject.place */
export type Formation = () => Vec3;
/** 列表里的距离是画面里的几倍：会战摊开几十公里，画面里收紧才放得下 */
const PLACE_SCALE = 3;

/** 固定种子的伪随机数：每次打开都是同一个场面，改配置前后才好对比 */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** 摆示例场景的工具：放一个、放一群、放一支舰队；舰船自动起驾驶员名字，会动的自动有速度 */
export function sceneKit(seed: number) {
  const random = seeded(seed);
  const objects: SampleObject[] = [];
  let pilots = 0;

  // 三个均匀分布相加，近似正态：中间密、四周疏
  const spread = () => (random() + random() + random() - 1.5) * 2;
  const clamp = (value: number) => Math.min(96, Math.max(3, value));

  const motion = (top: number) => {
    const velocity = Math.round(top * (0.3 + random() * 0.7));
    const radial = Math.round(velocity * (random() * 2 - 1));
    return { velocity, radial, transversal: Math.round(Math.sqrt(velocity ** 2 - radial ** 2)) };
  };
  const crew = () => {
    const serial = pilots++;
    const name = `${FIRST[serial % FIRST.length]} ${LAST[Math.floor(serial / FIRST.length) % LAST.length]}`;
    const round = Math.floor(serial / (FIRST.length * LAST.length));
    return {
      pilot: round ? `${name} ${'I'.repeat(round + 1)}` : name,
      shipName: `Hull ${serial + 1}`,
    };
  };

  /** 放一个对象，返回它的编号 */
  function put(
    key: SampleTypeKey,
    at: readonly [x: number, y: number, distance: number] | { place: Vec3 },
    more: Partial<SampleObject> = {},
  ): string {
    const [typeID, groupID, icon, kind, size, top] = SAMPLE_TYPES[key];
    const id = `${key}-${objects.length}`;
    const [x, y, distance] =
      'place' in at
        ? [50, 50, Math.max(1200, Math.round(Math.hypot(...at.place) * PLACE_SCALE))]
        : at;
    objects.push({
      id,
      typeID,
      groupID,
      icon,
      kind,
      ...(kind === 'ship' && crew()),
      ...((top > 0 || kind === 'ship') && motion(top)),
      ...more,
      states: [...(more.states ?? [])],
      distance,
      size,
      x,
      y,
      ...('place' in at && { place: at.place }),
    });
    return id;
  }

  function scatter(
    count: number,
    key: SampleTypeKey,
    [x, y, wide, distance]: Area,
    more?: Partial<SampleObject>,
  ): string[] {
    return Array.from({ length: count }, () =>
      put(
        key,
        [
          clamp(x + spread() * wide),
          clamp(y + spread() * wide),
          Math.max(1200, Math.round(distance * (1 + spread() * 0.25))),
        ],
        more,
      ),
    );
  }

  const fleet = (hulls: Partial<Record<SampleTypeKey, number>>, side: Side, area: Area) =>
    Object.entries(hulls).flatMap(([key, count]) =>
      scatter(count, key as SampleTypeKey, area, side),
    );

  const direction = (): Vec3 => {
    const up = random() * 2 - 1;
    const turn = random() * Math.PI * 2;
    const flat = Math.sqrt(1 - up * up);
    return [flat * Math.cos(turn), up, flat * Math.sin(turn)];
  };
  /** 挤成一团：椭球里到处都有，中间稍密 */
  const cloud =
    (center: Vec3, radii: Vec3): Formation =>
    () => {
      const out = direction();
      const far = Math.sqrt(random());
      return [0, 1, 2].map((i) => center[i]! + out[i]! * radii[i]! * far) as unknown as Vec3;
    };
  /** 贴着球面，略有里外 */
  const shell =
    (center: Vec3, radius: number): Formation =>
    () => {
      const out = direction();
      const far = radius * (1 + random() * 0.08);
      return [0, 1, 2].map((i) => center[i]! + out[i]! * far) as unknown as Vec3;
    };

  /** 按阵形放 */
  const form = (
    counts: Partial<Record<SampleTypeKey, number>>,
    formation: Formation,
    more?: Partial<SampleObject>,
  ) =>
    Object.entries(counts).flatMap(([key, count]) =>
      Array.from({ length: count }, () => put(key as SampleTypeKey, { place: formation() }, more)),
    );

  const finish = (combat: Partial<Combat> = {}) => ({
    objects,
    combat: { locked: [], damage: [], broadcasting: [], ...combat },
  });

  return { put, scatter, fleet, cloud, shell, form, finish };
}
