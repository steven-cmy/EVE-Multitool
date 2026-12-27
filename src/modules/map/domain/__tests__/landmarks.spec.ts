import { expect, it } from 'vitest';
import { createLandmarksCollector } from '../../../../../scripts/landmarks.mjs';

const LY = 9.4607304725808e15;
const at = (x: number, y: number, z: number) => ({ x: x * LY, y: y * LY, z: z * LY });
const flat = (x: number, y: number) => ({ x: x * LY, y: y * LY });

it('地标按自己的坐标放，二维位置按附近的星系推算，同名的星系和星座带上 ID', () => {
  const collector = createLandmarksCollector();
  // 二维布局：俯视图放大两倍再平移
  for (const [i, [x, z]] of [
    [0, 0],
    [10, 0],
    [0, 10],
    [10, 10],
  ].entries()) {
    collector.addSystem({
      solarSystemID: 30000001 + i,
      name: { en: `S${i}` },
      position: at(x!, 3, z!),
      position2D: flat(2 * x! + 1, 2 * z! - 1),
    });
  }
  collector.addConstellation({ constellationID: 20000001, name: { en: 'Araz' } });
  collector.addRegion({ regionID: 10000001, name: { en: 'A' }, description: { en: 'text' } });
  collector.addRegion({ regionID: 10000002, name: { en: 'B' } });
  const add = (landmarkID: number, en: string, position: object, more = {}) =>
    collector.addLandmark({ landmarkID, name: { en }, description: { en }, position, ...more });
  add(1, 'Void', at(4, 1, 6));
  add(2, 'S1', at(10, 3, 0), { locationID: 30000004 });
  add(3, 'Araz', at(0, 3, 0));
  const { landmarks, regions } = collector.finish();
  expect(landmarks.map((row) => [row[0], ...row.slice(1, 6), row[8], row[9]])).toEqual([
    [1, 4000, 1000, 6000, 9000, 11000, 0, 0],
    [2, 10000, 3000, 0, 21000, -1000, 30000002, 0],
    [3, 0, 3000, 0, 1000, -1000, 0, 20000001],
  ]);
  expect(regions).toEqual([[10000001, { en: 'text' }]]);
});

it('有客户端里的二维坐标就直接用，没有的照旧推算', () => {
  const collector = createLandmarksCollector();
  collector.addSystem({
    solarSystemID: 30000001,
    name: { en: 'S0' },
    position: at(0, 0, 0),
    position2D: flat(0, 0),
  });
  for (const landmarkID of [1, 2]) {
    collector.addLandmark({
      landmarkID,
      name: { en: `L${landmarkID}` },
      description: { en: 'text' },
      position: at(1, 0, 1),
    });
  }
  const guess = collector.finish().landmarks.map((row) => row.slice(4, 6));
  const { landmarks } = collector.finish(new Map([[1, [-20 * LY, 25 * LY]]]));
  expect(landmarks.map((row) => row.slice(4, 6))).toEqual([[-20000, 25000], guess[1]]);
  expect(landmarks.map((row) => row[10])).toEqual([0, 1]);
});
