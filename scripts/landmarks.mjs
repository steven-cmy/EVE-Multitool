/**
 * 星图上的地标和星域简介，全部来自 SDE：
 *  - map-landmarks.json：地标（landmarks 表）的位置、名称和简介；二维位置来自客户端（clientMap.mjs），取不到时推算；
 *  - region-descriptions.json：星域自己的简介（mapRegions 表）。SDE 没有星系和星座的简介。
 */

const METERS_PER_LIGHT_YEAR = 9.4607304725808e15;
/** 估算二维位置时参考几个最近的星系 */
const NEIGHBOURS = 6;

const lightYears = (p) => [p.x, p.y, p.z].map((v) => v / METERS_PER_LIGHT_YEAR);

/** 最小二乘的斜率：二维布局大致是俯视图按比例放大 */
const slope = (pairs) => {
  const mean = (i) => pairs.reduce((sum, pair) => sum + pair[i], 0) / pairs.length;
  const [a, b] = [mean(0), mean(1)];
  let [up, down] = [0, 0];
  for (const [x, y] of pairs) {
    up += (x - a) * (y - b);
    down += (x - a) ** 2;
  }
  return down ? up / down : 1;
};

export function createLandmarksCollector() {
  const systems = [];
  /** 英文名 → ID：有些地标就是某个星系或星座，简介也是它的 */
  const names = { system: new Map(), constellation: new Map() };
  const regions = [];
  const landmarks = [];

  /** 没有真实的二维位置时，按俯视最近的几个星系推算 */
  const flatten = ([x, , z]) => {
    const known = systems.filter((s) => s.flat);
    const [sx, sz] = [0, 1].map((i) => slope(known.map((s) => [s.at[i * 2], s.flat[i]])));
    const near = known
      .map((s) => ({ s, d: Math.hypot(s.at[0] - x, s.at[2] - z) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, NEIGHBOURS);
    let [weight, u, v] = [0, 0, 0];
    for (const { s, d } of near) {
      const w = 1 / (d * d + 0.05);
      weight += w;
      u += w * (s.flat[0] + sx * (x - s.at[0]));
      v += w * (s.flat[1] + sz * (z - s.at[2]));
    }
    return near.length ? [u / weight, v / weight] : [x, z];
  };

  return {
    addSystem(record) {
      // 虫洞空间没有地标
      if (!record.position || record.solarSystemID >= 31_000_000) return;
      names.system.set(record.name?.en, record.solarSystemID);
      const flat = record.position2D;
      systems.push({
        at: lightYears(record.position),
        flat: flat && [flat.x, flat.y].map((v) => v / METERS_PER_LIGHT_YEAR),
      });
    },
    addConstellation(record) {
      names.constellation.set(record.name?.en, record.constellationID);
    },
    addRegion(record) {
      if (record.description?.en) regions.push([record.regionID, record.description]);
    },
    addLandmark(record) {
      if (record.position && record.name?.en && record.description?.en) landmarks.push(record);
    },
    /**
     * landmarks：[ID, x, y, z, 二维 x, 二维 y, 名称, 简介, 同名星系, 同名星座]，
     * 坐标单位 0.001 光年，没有同名的写 0。locationID 和坐标对不上，游戏按坐标标，所以不用它。
     *
     * @param flatByID 地标 ID → 二维位置，单位米；没有的推算
     */
    finish(flatByID = new Map()) {
      return {
        landmarks: landmarks.map((record) => {
          const at = lightYears(record.position);
          const flat = flatByID.get(record.landmarkID)?.map((v) => v / METERS_PER_LIGHT_YEAR);
          return [
            record.landmarkID,
            ...[...at, ...(flat ?? flatten(at))].map((v) => Math.round(v * 1000)),
            record.name,
            record.description,
            names.system.get(record.name.en) ?? 0,
            names.constellation.get(record.name.en) ?? 0,
            flat ? 0 : 1,
          ];
        }),
        regions,
      };
    },
  };
}
