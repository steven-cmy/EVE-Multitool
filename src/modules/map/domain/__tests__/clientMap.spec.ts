// @vitest-environment node
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { oreRows, parseBelts, parseLandmarks } from '../../../../../scripts/clientMap.mjs';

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
  return Buffer.concat([u32(body.length + 4), body, u32(foot.length + 4)]);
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
