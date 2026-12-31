// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  oreRows,
  parseBelts,
  parseLandmarks,
  parseFacings,
  parseStationLooks,
  parseWrecks,
} from '../../../../../scripts/clientMap.mjs';

const u32 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32LE(value, i * 4));
  return out;
};
/** 索引在末尾的字典：总长、各个值、条数、每条索引、索引的长度 */
const dict = (values: [key: number, value: Buffer][], entrySize = 8) => {
  let at = 0;
  const entries = values.map(([key, value]) => {
    const entry = Buffer.concat([u32(key, at), Buffer.alloc(entrySize - 8)]);
    at += value.length;
    return entry;
  });
  const foot = Buffer.concat([u32(values.length), ...entries]);
  const body = Buffer.concat([...values.map(([, value]) => value), foot]);
  return Buffer.concat([u32(body.length + 4), body, u32(foot.length)]);
};
const note = Buffer.from('layout');
const layout = createHash('sha256').update(note).digest('hex');
const file = (data: Buffer) => Buffer.concat([u32(note.length), note, data]);

it('读出每条小行星带的矿石', () => {
  const ores = dict([
    [1230, u32(12)],
    [17470, u32(3)],
  ]);
  const data = file(
    dict(
      [
        [40000003, ores],
        [40000009, dict([])],
      ],
      12,
    ),
  );
  expect([...parseBelts(data, layout)]).toEqual([
    [
      40000003,
      [
        [1230, 12],
        [17470, 3],
      ],
    ],
    [40000009, []],
  ]);
});

it('读出有二维坐标的地标，前面有别的可选字段也认得', () => {
  const spot = Buffer.alloc(16);
  spot.writeDoubleLE(-1.5e17, 0);
  spot.writeDoubleLE(2.5e17, 8);
  const row = (flags: number, ...parts: Buffer[]) =>
    Buffer.concat([Buffer.alloc(33), u32(flags, 0), ...parts]);
  const data = file(
    dict([
      [1, row(4, u32(0), spot)],
      [2, row(6, u32(0, 4), u32(30000001), spot)],
      [3, row(2, u32(0), u32(30000001))],
    ]),
  );
  expect([...parseLandmarks(data, layout)]).toEqual([
    [1, [-1.5e17, 2.5e17]],
    [2, [-1.5e17, 2.5e17]],
  ]);
});

describe('空间站的外观，空间站和星门的朝向', () => {
  /** 固定部分、标志位，再是各个长度不定的字段 */
  const row = (fixed: number, flags: number, ...parts: Buffer[]) => {
    let at = 0;
    const offsets = parts.map((part) => (at += part.length) - part.length);
    return Buffer.concat([Buffer.alloc(fixed), u32(flags, 0, ...offsets), ...parts]);
  };
  const other = u32(99);
  const turn = (...values: number[]) => Buffer.from(Float64Array.from(values).buffer);
  const station = (graphicID: number, turned: boolean) =>
    turned
      ? row(58, 1, turn(206.8, 0, 11), u32(graphicID), other)
      : row(58, 0, u32(graphicID), other);
  const stations = (id: number, graphicID: number, turned = false) =>
    dict([[id, station(graphicID, turned)]], 12);
  const moon = row(36, 1 | 2, other, stations(63, 1003), other);
  // 有名称、卫星、空间站，没有小行星带
  const planet = row(
    40,
    1 | 2 | 4,
    other,
    other,
    other,
    dict([[41, moon]], 12),
    stations(62, 1002, true),
  );
  const bare = row(40, 0, other, other);
  const planets = dict(
    [
      [31, planet],
      [32, bare],
    ],
    12,
  );
  const star = row(12, 1 | 2, other, stations(61, 1001));
  const gates = dict(
    [
      [51, row(32, 0)],
      [52, row(32, 1 | 4, turn(207.5, 9.7, 0), other)],
    ],
    12,
  );
  const data = file(
    dict(
      [
        // 有说明和恒星
        [30000001, row(98, 1 | 128, other, planets, star, gates)],
        [30000002, row(98, 32, dict([], 12), other, dict([], 12))],
      ],
      12,
    ),
  );

  it('恒星、行星、卫星旁边的都读到，跳过没写的字段', () => {
    expect([...parseStationLooks(data, layout)].sort()).toEqual([
      [61, 1001],
      [62, 1002],
      [63, 1003],
    ]);
  });

  it('写了朝向的空间站和星门', () => {
    expect([...parseFacings(data, layout)]).toEqual([
      [62, [206.8, 0, 11]],
      [52, [207.5, 9.7, 0]],
    ]);
  });

  it('结构变了就报错', () => {
    expect(() => parseStationLooks(data)).toThrow('layout changed');
  });
});

it('结构说明变了就报错，不猜', () => {
  expect(() => parseBelts(file(dict([], 12)), 'other')).toThrow('layout changed');
});

it('星系按矿石分组合计，小行星带保留具体矿石', () => {
  const belts = new Map<number, [number, number][]>([
    [
      2,
      [
        [1230, 5],
        [17470, 2],
      ],
    ],
    [1, [[1230, 1]]],
  ]);
  const systems = new Map([
    [1, 30],
    [2, 30],
  ]);
  const groups = new Map([
    [1230, 462],
    [17470, 462],
  ]);
  expect(oreRows(belts, systems, groups)).toEqual({
    systems: [[30, 462, 8]],
    belts: [
      [1, 1230, 1],
      [2, 1230, 5, 17470, 2],
    ],
  });
});

it('读出物品的残骸，没有的不收；结构变了就报错', () => {
  const u64 = (value: number) => {
    const out = Buffer.alloc(8);
    out.writeBigUInt64LE(BigInt(value));
    return out;
  };
  const record = (type: number, wreck: number) => {
    const out = Buffer.alloc(152);
    out.writeUInt32LE(type, 0);
    out.writeUInt32LE(wreck, 140);
    return out;
  };
  const layoutId = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  // 指针从 0x18 算起：表在 0x28，三个桶，中间一个是空的
  const table = 0x28;
  const first = table + 8 * 4;
  const second = first + 8 + 152 * 2;
  const data = Buffer.concat([
    layoutId,
    Buffer.alloc(16),
    u64(table - 0x18),
    u64(3),
    u64(first - 0x18),
    u64(0),
    u64(second - 0x18),
    u64(2),
    record(587, 26468),
    record(670, 0),
    u64(1),
    record(645, 26472),
  ]);
  expect([...parseWrecks(data, layoutId.toString('hex'))]).toEqual([
    [587, 26468],
    [645, 26472],
  ]);
  expect(() => parseWrecks(data)).toThrow('new layout');
});
