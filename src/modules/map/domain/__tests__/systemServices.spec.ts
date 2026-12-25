import { expect, it } from 'vitest';
import { countSystemServices, starClass } from '../../../../../scripts/systemServices.mjs';

it('民兵办公室和安全办公室看空间站的所有者，其他的看运营类型', () => {
  const everything = [5, 10, 13, 14, 15, 21, 26, 27];
  const rows = countSystemServices({
    stations: [
      { solarSystemID: 2, operationID: 1, ownerID: 10 },
      { solarSystemID: 2, operationID: 2, ownerID: 10 },
      { solarSystemID: 1, operationID: 1, ownerID: 11 },
      { solarSystemID: 3, operationID: 1, ownerID: 11 },
    ],
    operations: new Map([
      [1, everything],
      [2, [24]],
    ]),
    corporationFaction: new Map([
      [10, 500001],
      [11, 500006],
    ]),
    militiaFactions: new Set([500001]),
    security: new Map([
      [1, 0.4],
      [2, 0.3],
      [3, 0.9],
    ]),
  });
  expect(rows).toEqual([
    [1, 1, 1, 1, 1, 1, 0, 1, 1],
    [2, 2, 1, 1, 1, 1, 1, 1, 0],
    [3, 1, 1, 1, 1, 1, 0, 1, 0],
  ]);
});

it('从恒星类型名取光谱型', () => {
  expect(starClass('Sun K7 (Orange)')).toBe('K');
  expect(starClass('Sun A0IV (Turbulent Blue Subgiant)')).toBe('A');
  expect(starClass(undefined)).toBe('');
});
