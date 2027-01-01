import { expect, it } from 'vitest';
import type { Site } from '../data';
import { versionsOf } from '../versions';

const site = (id: number, more: Partial<Site> = {}): Site => ({
  id,
  name: { en: 'Den' },
  kind: 24,
  factionID: 1,
  level: 5,
  ded: 0,
  anomaly: 0,
  counts: { rooms: 1, gates: 0, sentries: 2, boxes: 0 },
  ...more,
});

it('先用标题或建筑，再用数量；势力、等级分得出来就不写编号，都一样才写', () => {
  const rows = [
    site(1),
    site(2),
    site(3, { counts: { rooms: 1, gates: 0, sentries: 3, boxes: 0 } }),
    site(4),
    site(5, { factionID: 2 }),
    site(6, { name: { en: 'Other' } }),
  ];
  const marks = new Map([['1 Den', 'Rock']]);
  const features = (self: Site) =>
    versionsOf({ marks }, rows, self).map(({ row, feature }) => [row.id, feature?.kind]);
  const all = [
    [1, 'mark'],
    [2, 'same'],
    [3, 'counts'],
    [4, 'same'],
    [5, undefined],
  ];
  // 从哪一版看都是同一个写法
  expect(features(rows[0]!)).toEqual(all);
  expect(features(rows[4]!)).toEqual(all);
  expect(features(rows[5]!)).toEqual([]);
});

it('几个任务用同一个副本时只算一个版本，用正在看的那一条', () => {
  const mission = (id: number, dungeonID: number) => ({ ...site(id), dungeonID });
  const rows = [mission(1, 50), mission(2, 50), mission(3, 51)];
  expect(versionsOf({ marks: new Map() }, rows, rows[1]!).map(({ row }) => row.id)).toEqual([2, 3]);
  expect(versionsOf({ marks: new Map() }, rows.slice(0, 2), rows[0]!)).toEqual([]);
});
