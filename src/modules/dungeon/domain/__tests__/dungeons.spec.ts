// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  marksOf,
  type ClientDungeon,
  type ClientObject,
  createDungeonsCollector,
  gridOf,
  KINDS,
  landingOf,
  linkRooms,
  parseDungeons,
  SHARDS,
  UNIT,
  waveIn,
} from '../../../../../scripts/dungeons.mjs';
import * as reader from '../data';

const BASE = 0x18;
/** 拼一个 .fsdbinary：先留好位置，子表写在后面 */
class Writer {
  private parts: Buffer[] = [Buffer.alloc(BASE + 16)];
  private size = BASE + 16;
  constructor(layout: string) {
    Buffer.from(layout, 'hex').copy(this.parts[0]!);
  }
  put(block: Buffer): number {
    const at = this.size - BASE;
    this.parts.push(block);
    this.size += block.length;
    return at;
  }
  text(value: string): number {
    const body = Buffer.from(value);
    return this.put(Buffer.concat([u64(body.length), body]));
  }
  list(rows: Buffer[]): number {
    return this.put(Buffer.concat([u64(rows.length), ...rows]));
  }
  /** 一张桶表，只有一个桶 */
  dict(rows: Buffer[]): number {
    return this.put(Buffer.concat([u64(1), u64(this.list(rows))]));
  }
  done(top: number): Buffer {
    const out = Buffer.concat(this.parts);
    out.writeBigUInt64LE(BigInt(top), BASE + 8);
    return out;
  }
}
const u64 = (value: number) => {
  const out = Buffer.alloc(8);
  out.writeBigUInt64LE(BigInt(value));
  return out;
};
const record = (
  size: number,
  ints: Record<number, number>,
  floats: Record<number, number> = {},
) => {
  const out = Buffer.alloc(size);
  for (const [at, value] of Object.entries(ints)) out.writeInt32LE(value, Number(at));
  for (const [at, value] of Object.entries(floats)) out.writeFloatLE(value, Number(at));
  return out;
};

const LAYOUT = '00112233445566778899aabbccddeeff';
it('读出难度、势力、限船、房间、摆放物和刷怪的触发器的怪群编号', () => {
  const file = new Writer(LAYOUT);
  const triggers = file.dict(
    // 种类不同也照读，没有怪群编号的不算；备注里写了第几波的记下来
    [
      record(72, { 0: 0, 52: 900, 64: 160 }),
      record(72, { 0: 1, 52: 901, 60: 1, 64: 170 }),
      record(72, { 0: 2, 24: file.text('Wave 2'), 52: 902, 60: 1, 64: 176 }),
      record(72, { 0: 3, 64: 160 }),
    ],
  );
  const objects = file.dict([
    record(
      160,
      // 104 的第 1 位说明写了分散距离；100 的第 4 个字节是“触发后才出现”
      { 0: 7, 24: triggers, 84: 1500, 100: 1 << 24, 104: 1, 148: 17831 },
      // 152、120、140 是偏航、俯仰、滚转
      { 72: 250000, 120: 20, 124: 100, 128: -50.5, 132: 3000, 136: 800, 140: -30, 152: 90 },
    ),
  ]);
  const name = file.text(' R1 ');
  const rooms = file.dict([
    record(104, { 0: 5, 40: objects, 64: name, 76: 11, 80: 12, 84: 2, 88: -1, 92: 4 }),
  ]);
  const gates = file.list([record(24, { 8: 445, 16: 7 })]);
  const main = record(120, { 0: 42, 24: gates, 40: rooms, 72: 4, 84: 7, 92: 500011 });
  const others = Array.from({ length: 4999 }, (_, i) => record(120, { 0: 100 + i }));
  const data = file.done(file.dict([main, ...others]));

  expect(parseDungeons(data, new Set([42]), LAYOUT)).toEqual(
    new Map([
      [
        42,
        {
          level: 4,
          factionID: 500011,
          entry: 7,
          ships: new Map([[7, [445]]]),
          rooms: [
            {
              id: 5,
              name: 'R1',
              message: [11, 12],
              grid: [2, -1, 4],
              objects: [
                {
                  id: 7,
                  type: 17831,
                  at: [100, -50.5, 3000],
                  amount: 800,
                  turn: [90, 20, -30],
                  aggression: 250000,
                  jitter: 1500,
                  waits: true,
                  spawns: [
                    { group: 900, triggered: false, wave: 0 },
                    { group: 901, triggered: true, wave: 0 },
                    { group: 902, triggered: true, wave: 2 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    ]),
  );
  // 结构变了、数量不对都是读错了，不写出坏文件
  expect(() => parseDungeons(data, new Set([42]))).toThrow('new layout');
  const few = new Writer(LAYOUT);
  expect(() =>
    parseDungeons(few.done(few.dict([record(120, { 0: 1 })])), new Set([42]), LAYOUT),
  ).toThrow('only 1');
});

it('备注里的第几波：数字和英文序数都认', () => {
  expect(['Wave 3', 'Second Wave', 'Swarm', ''].map(waveIn)).toEqual([3, 2, 0, 0]);
});

describe('门通向哪间', () => {
  /** 名字、格子、门的方向 */
  const room = (name: string, spot: number[], ...gates: [id: number, ...at: number[]][]) => ({
    name,
    spot,
    gates: gates.map(([id, ...at]) => ({ id, at })),
  });
  const links = (rooms: ReturnType<typeof room>[], first = 0) => {
    const { order, to } = linkRooms(rooms, first);
    return {
      order,
      to: Object.fromEntries(
        [...to].map(([id, { room, sure }]) => [id, sure ? `${room}` : `${room}?`]),
      ),
    };
  };

  it('两间、三间的一条线没有别的可能；没有门的是最后一间', () => {
    expect(links([room('', [0, 0, 0], [1, 0, 0, 9e4]), room('', [1, 0, 0])])).toEqual({
      order: [0, 1],
      to: { 1: '1' },
    });
    expect(
      links(
        [
          room('R2', [0, 0, 1], [2, 0, 0, 0]),
          room('R1', [0, 0, 0], [1, 0, 0, 0]),
          room('X', [5, 0, 0]),
        ],
        1,
      ),
    ).toEqual({
      order: [1, 0, 2],
      to: { 1: '0', 2: '2' },
    });
  });

  it('更长的一条线按房间名里的数字排，没有数字按近的排，都算推测', () => {
    const line = (names: string[], spots: number[]) =>
      names.map((name, i) =>
        room(
          name,
          [spots[i]!, 0, 0],
          ...(i < names.length - 1 ? [[i + 1, 0, 0, 0] as [number, ...number[]]] : []),
        ),
      );
    expect(links(line(['R0', 'Room 3', 'R2', 'R4'], [0, 1, 2, 3])).order).toEqual([0, 2, 1, 3]);
    expect(links(line(['a', 'b', 'c', 'd'], [0, 5, 1, 9]))).toEqual({
      order: [0, 2, 1, 3],
      to: { 1: '2?', 3: '1?', 2: '3?' },
    });
  });

  it('岔路看门朝哪边，每一间都走得到；旁支接在通向它的那间后面', () => {
    const found = links([
      room('R0', [0, 0, 0], [1, 0, 0, 5e4]),
      room('R1', [0, 0, 1], [2, 0, 0, 5e4], [3, 5e4, 0, 0]),
      room('R2', [0, 0, 2]),
      room('S1', [1, 0, 1]),
    ]);
    expect(found).toEqual({ order: [0, 1, 3, 2], to: { 1: '1?', 2: '2?', 3: '3?' } });
  });

  it('有去有回的迷宫只看方向；房间太多就不猜', () => {
    const corner = (x: number, z: number, id: number) =>
      room('', [x, 0, z], [id, x ? -9e4 : 9e4, 0, 0], [id + 1, 0, 0, z ? -9e4 : 9e4]);
    const maze = [corner(0, 0, 1), corner(1, 0, 3), corner(0, 1, 5), corner(1, 1, 7)];
    expect(links(maze).to).toEqual({
      1: '1?',
      2: '2?',
      3: '0?',
      4: '3?',
      5: '3?',
      6: '0?',
      7: '2?',
      8: '1?',
    });
    const big = Array.from({ length: 17 }, (_, i) =>
      room(`G${17 - i}`, [i, 0, 0], [i, 1, 0, 0], [99 - i, 1, 0, 0]),
    );
    const { order, to } = links(big, 3);
    expect(to).toEqual({});
    expect(order.slice(0, 3)).toEqual([3, 16, 15]);
  });

  it('格子只留先后次序', () => {
    expect(gridOf([{ grid: [0, 5, 0] }, { grid: [300, 5, -5] }, { grid: [310, 0, 0] }])).toEqual([
      [0, 1, 1],
      [1, 1, 0],
      [2, 0, 1],
    ]);
  });
});

it('落点：第一间是入口，后面的是信标；有几个信标时算推测', () => {
  const spot = (id: number, type: number, groups: number[] = []): ClientObject => ({
    id,
    type,
    at: [id, 0, 0],
    spawns: groups.map((group) => ({ group, triggered: false, wave: 0 })),
  });
  expect(landingOf([spot(1, 5), spot(2, 10124)], 1)).toEqual({ at: [1, 0, 0], sure: true });
  expect(landingOf([spot(9, 10124, [900, 901]), spot(4, 10124)], 1)).toEqual({
    at: [4, 0, 0],
    sure: true,
  });
  expect(landingOf([spot(9, 10124), spot(4, 10124)], 1)).toEqual({ at: [4, 0, 0], sure: false });
  expect(landingOf([spot(3, 5)], 1)).toBeUndefined();
});

it('生成的文件读得回来：清单、房间、距离都对，页面里抄的常数一致', () => {
  expect([reader.SHARDS, reader.UNIT, reader.ITEM_KINDS]).toEqual([SHARDS, UNIT, KINDS]);
  const collector = createDungeonsCollector();
  const type = (typeID: number, groupID: number, en: string, radius = 0) =>
    collector.addType({ typeID, groupID, radius, name: { en, zh: `${en}（中）` } }, 11);
  type(17831, 366, 'Gate', 12000);
  type(20, 383, 'Sentry');
  type(30, 306, 'Cargo');
  type(40, 319, 'Bunker (do not translate)', 500);
  collector.addType({ typeID: 1230, groupID: 462, volume: 0.1, name: { en: 'Veldspar' } }, 25);
  const shaped = (typeID: number, graphicID: number, en: string) =>
    collector.addType({ typeID, groupID: 226, graphicID, name: { en } }, 11);
  shaped(10124, 1, 'Beacon');
  shaped(60, 2, 'ENV_Marker');
  collector.addType({ typeID: 90, groupID: 1975, graphicID: 1, name: { en: 'Billboard' } }, 11);
  collector.addType({ typeID: 91, groupID: 1975, graphicID: 3, name: { en: 'Prop' } }, 11);
  collector.addGraphic({ graphicID: 3, sofHullName: 'board' });
  collector.addGraphic({ graphicID: 1, sofHullName: 'beacon' });
  collector.addGraphic({ graphicID: 2, graphicFile: 'res:/dx9/model/trigbeacon01.red' });
  collector.addType({ typeID: 50, groupID: 1, name: { en: 'Rifter' } }, 6);
  collector.addArchetype({ archetypeID: 24, title: { en: 'Combat Sites' } });
  collector.addArchetype({ archetypeID: 99, title: { en: 'Unused' } });
  collector.addDungeon({
    dungeonID: 33,
    name: { en: 'Den', zh: '巢穴（难度9）' },
    archetypeID: 24,
    factionID: 500021,
    description: { en: 'DED rates this 6 of 10.' },
  });
  const mission = (missionID: number, more: object = {}) =>
    collector.addMission({
      missionID,
      name: { en: 'Den' },
      killMission: { dungeonID: 65, objectiveTypeID: 30, objectiveQuantity: 2 },
      missionRewards: {
        bonusTimeInterval: 60,
        bonusReward: { rewardTypeID: 29, rewardQuantity: 900 },
      },
      ...more,
    });
  mission(9);
  mission(8);
  mission(7, { killMission: {} });
  expect(collector.wanted()).toEqual(new Set([33, 65]));

  const at = (
    id: number,
    typeID: number,
    x: number,
    groups: number[] = [],
    more: Partial<ClientObject> = {},
  ): ClientObject => ({
    id,
    type: typeID,
    at: [x, 0, 0],
    spawns: groups.map((group) => ({ group, triggered: group > 900, wave: 0 })),
    ...more,
  });
  const dungeon = (rooms: ClientObject[][]): ClientDungeon => ({
    level: 4,
    factionID: 500011,
    entry: 1,
    ships: new Map([[2, [445]]]),
    rooms: rooms.map((objects, i) => ({
      id: i,
      name: `R${i}`,
      message: i ? [11, 12] : [11, 0],
      grid: [i * 5, 0, 0],
      objects,
    })),
  });
  const { list, shards } = collector.finish(
    new Map([
      [
        33,
        dungeon([
          [
            at(1, 10124, 0, [], { turn: [90, 0, 360] }),
            at(2, 17831, 40000),
            at(3, 50, 10),
            at(4, 10124, 9000, [900], { aggression: 30000, jitter: 500 }),
            at(5, 60, 9000, [901], { aggression: 20000 }),
          ],
          [at(6, 10124, 100), at(7, 20, 3100), at(8, 40, 2100), at(9, 40, 5e6)],
        ]),
      ],
      [
        65,
        dungeon([
          [
            at(1, 10124, 0),
            at(2, 30, 5000),
            at(3, 1230, 6000, [], { amount: 1200.4 }),
            at(4, 1230, 7000, [], { amount: -5 }),
            at(5, 91, 8000),
            at(6, 90, 9000),
          ],
        ]),
      ],
    ]),
    new Map([
      [11, { en: '[d]Incoming', zh: '通讯', de: '[d]Incoming' }],
      [12, { en: 'Stay\r\naway', zh: '别过来' }],
    ]),
  );
  const built = reader.buildList({ client: 1, ...list } as unknown as reader.DungeonsFile);
  expect(built.sites).toEqual([
    {
      id: 33,
      name: { en: 'Den', zh: '巢穴（难度9）' },
      kind: 24,
      factionID: 0,
      level: 4,
      ded: 6,
      anomaly: 9,
      counts: { rooms: 2, gates: 1, sentries: 1, boxes: 0 },
    },
  ]);
  // 内容一样的任务只留先读到的一条
  expect(built.missions).toEqual([
    expect.objectContaining({
      id: 9,
      dungeonID: 65,
      factionID: 500011,
      item: { typeID: 30, count: 2 },
      reward: undefined,
      bonus: { typeID: 29, count: 900, minutes: 60 },
    }),
  ]);
  expect([...built.kinds]).toEqual([[24, { en: 'Combat Sites' }]]);

  // 33 和 65 都在 1 号文件里
  const file = { client: 1, ...shards[1]! } as unknown as reader.RoomsFile;
  // 同一处的几群合在一起，编号都留着
  expect(file.dungeons[33]![0]!.spawns).toEqual([[900, 0, 0, 2, 900, 901]]);
  // 距离取最大的；一群一开始就在，一群触发后才刷
  expect(file.dungeons[33]![0]!.spawnInfo).toEqual([[30000, 500, 1, 1, 0]]);
  const [first, second] = reader.buildRooms(file, 33)!;
  // 有船体配方的才有模型；转了的写朝向，都没有转的写 0
  const quarter = Math.SQRT1_2;
  const [beacon] = first!.items;
  expect(beacon!.model).toMatchObject({ graphicID: 1 });
  const { rotation } = beacon!.model!;
  expect(rotation.map((value) => Math.round(Math.abs(value) * 1e6) / 1e6)).toEqual(
    [0, quarter, 0, quarter].map((value) => Math.round(value * 1e6) / 1e6),
  );
  expect(first!.items[2]!.model).toBeUndefined();
  expect(first!.gates[0]!.model).toBeUndefined();
  expect(file.dungeons[33]![0]!.turns![0]).toBe(0);
  expect(file.dungeons[33]![1]!.turns!.every((row) => row === 0)).toBe(true);
  expect(first!.gates).toEqual([
    expect.objectContaining({ typeID: 17831, away: 28000, to: 1, sure: true, ships: [445] }),
  ]);
  // 没有正文的不算有进场提示；“[d]”和 \r 去掉，和英文一样的不重复写
  expect([first!.message, second!.message]).toEqual([
    undefined,
    [
      { en: 'Incoming', zh: '通讯' },
      { en: 'Stay\naway', zh: '别过来' },
    ],
  ]);
  expect(first!.spawns).toEqual([
    expect.objectContaining({
      kind: 'spawn',
      away: 9000,
      aggression: 30000,
      jitter: 500,
      entries: { initial: 1, later: 1, unclear: 0 },
      waves: [],
    }),
  ]);
  // 舰船不画，太远的不要；用信标模型的是信标，空模型的是看不见的；名称里的“不用翻译”去掉
  expect(first!.items.map(({ kind, away }) => [kind, away])).toEqual([
    ['beacon', 0],
    ['beacon', 9000],
    ['unseen', 9000],
  ]);
  expect([first!.landing!.beacon, second!.landing!.beacon]).toEqual([true, true]);
  expect(second!.items.map(({ kind, away, name }) => [kind, away, name.en])).toEqual([
    ['beacon', 0, 'Beacon'],
    ['structure', 1500, 'Bunker'],
    ['sentry', 3000, 'Sentry'],
  ]);
  // 布景在文件里还是普通建筑；用信标模型的仍算信标
  const [props] = reader.buildRooms(file, 65)!;
  expect(
    props!.items
      .filter(({ typeID }) => typeID === 90 || typeID === 91)
      .map(({ kind, model }) => [kind, model?.graphicID]),
  ).toEqual([
    ['scenery', 3],
    ['beacon', 1],
  ]);
  expect(file.types.find(([id]) => id === 91)![1]).toBe(KINDS.indexOf('structure'));
  // 可采集的写储量和单位体积，负数当作没有写；没有可采集物的房间不写这一项
  const [mine] = reader.buildRooms(file, 65)!;
  expect(mine!.items.filter(({ kind }) => kind === 'ore').map(({ reserve }) => reserve)).toEqual([
    { units: 1200.4, volume: 0.1 },
    { units: 0, volume: 0.1 },
  ]);
  expect(file.dungeons[33]![0]).not.toHaveProperty('amounts');
  expect(reader.buildRooms(file, 97)).toBeUndefined();
  expect(reader.itemPlace(reader.buildRooms(file, 33)!)).toEqual({ kind: 'drop', ids: [] });
  expect(reader.itemPlace(reader.buildRooms(file, 65)!)).toEqual({ kind: 'likely', ids: [2] });
});

it('同名的几个副本：先用 wiki 的标题，再用只有这一版才有的最大的建筑，几种语言都不能重名', () => {
  const thing = (typeID: number, radius: number, en: string, zh = en) => ({
    typeID,
    radius,
    name: { en, zh },
  });
  const things: Record<number, ReturnType<typeof thing>[]> = {
    1: [thing(10, 900, 'Gate')],
    2: [thing(10, 900, 'Gate'), thing(11, 50, 'Silo'), thing(12, 70, 'Factory')],
    // 英文不同、中文同名的不算；做副本的人自己用的名称不用
    3: [thing(10, 900, 'Gate'), thing(13, 80, 'Works', 'Factory'), thing(14, 99, 'env_rock')],
    4: [thing(10, 900, 'Gate')],
  };
  const marks = (titles: [number, string][]) =>
    marksOf(
      [
        [0, [1, 2, 3, 3]],
        [1, [4]],
      ],
      (id) => things[id]!,
      new Map(titles),
    );
  expect(
    marks([
      [1, 'Rock'],
      [4, 'Alone'],
    ]),
  ).toEqual([
    [1, 0, 'Rock'],
    [2, 0, { en: 'Silo', zh: 'Silo' }],
  ]);
  expect(
    marks([
      [1, 'Rock'],
      [2, 'Rock'],
    ]).map(([id]) => id),
  ).toEqual([2]);
});
