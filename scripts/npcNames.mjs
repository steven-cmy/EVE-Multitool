/**
 * 生成 public/sde/npc-names.json：NPC 军团、势力的各语言名称，和拼空间站名要用的字段。
 *
 * SDE 里没有空间站名，要按 CCP 的规则拼（前端 src/core/sde/npcNames.ts）：
 * https://developers.eveonline.com/docs/guides/staticdata/#celestial-names
 * 行星和卫星整表太大，前端不能下载，所以在这里查好少数有专名的天体，其余的由星系名和序号拼出来。
 */

/** 和英文相同的语言不写，前端会回退到英文 */
const compact = (name = {}) =>
  Object.fromEntries(Object.entries(name).filter(([lang, text]) => lang === 'en' || text !== name.en));

const byId = (a, b) => a[0] - b[0];

/**
 * @param planetNames `星系:行星序号` → 有专名的行星名称
 * @param getMoon 取一颗卫星的记录；只有绕着有专名的行星时才会用到
 */
export async function buildNpcNames({ stations, operations, corporations, factions, planetNames, getMoon }) {
  /** [stationID, 所绕天体的名称] */
  const orbits = [];
  for (const station of stations) {
    const planet = planetNames.get(`${station.solarSystemID}:${station.celestialIndex}`);
    if (!planet) continue;
    const moon = station.orbitIndex ? (await getMoon(station.orbitID))?.uniqueName : undefined;
    if (station.orbitIndex && !moon) {
      // 卫星没有专名：由前端接上“卫星 N”
      orbits.push([station.stationID, compact(planet), 1]);
    } else {
      orbits.push([station.stationID, compact(moon ?? planet)]);
    }
  }
  return {
    corporations: corporations.map((row) => [row.corporationID, compact(row.name)]).sort(byId),
    factions: factions.map(([id, name]) => [id, compact(name)]).sort(byId),
    operations: operations.map((row) => [row.operationID, compact(row.operationName)]).sort(byId),
    /** [stationID, 星系, 行星序号, 卫星序号, 军团, 业务]，没有的写 0 */
    stations: stations
      .map((row) => [
        row.stationID,
        row.solarSystemID,
        row.celestialIndex ?? 0,
        row.orbitIndex ?? 0,
        row.ownerID ?? 0,
        row.useOperationName ? (row.operationID ?? 0) : 0,
      ])
      .sort(byId),
    orbits: orbits.sort(byId),
  };
}
