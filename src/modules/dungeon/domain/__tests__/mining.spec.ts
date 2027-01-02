import { expect, it } from 'vitest';
import { buildRooms } from '../data';
import { allOres, oreRooms, oreTotals } from '../mining';
import { roomsFile } from './fixture';

const rooms = () => oreRooms(buildRooms(roomsFile(), 203)!);

it('按房间合并同一种，体积大的在前；没有可采集物的房间不列', () => {
  expect(
    rooms().map(({ room, ores }) => [
      room,
      ores.map(({ typeID, ids, units, volume, unknown }) => [
        typeID,
        ids.length,
        units,
        volume,
        unknown,
      ]),
    ]),
  ).toEqual([
    [0, [[1230, 1, 500, 50, 0]]],
    [
      2,
      [
        [16264, 1, 2, 2000, 0],
        [1230, 2, 1000, 100, 1],
      ],
    ],
  ]);
  expect(allOres(rooms()).map(({ typeID, units, ids }) => [typeID, units, ids.length])).toEqual([
    [16264, 2, 1],
    [1230, 1500, 3],
  ]);
  expect(oreRooms(buildRooms(roomsFile(), 101)!)).toEqual([]);
});

it('小计：每立方米只除有价格的体积；不知道储量或没有价格的标出来', () => {
  const [first, last] = rooms();
  expect(oreTotals(first!.ores, new Map([[1230, 20]]))).toEqual({
    count: 1,
    volume: 50,
    value: 10000,
    each: 200,
    partial: false,
  });
  expect(oreTotals(last!.ores, new Map([[1230, 20]]))).toEqual({
    count: 3,
    volume: 2100,
    value: 20000,
    each: 200,
    partial: true,
  });
  expect(oreTotals(first!.ores, new Map())).toMatchObject({ each: undefined, partial: true });
});

it('旧的数据文件没有储量，只数有几块', () => {
  const file = roomsFile();
  file.types = file.types.map(([id, kind, radius, name]) => [id, kind, radius, name]);
  for (const row of file.dungeons[203]!) delete row.amounts;
  const [first] = oreRooms(buildRooms(file, 203)!);
  expect(first!.ores).toMatchObject([{ units: 0, volume: 0, unknown: 1 }]);
});
