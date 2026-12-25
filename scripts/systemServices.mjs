/**
 * 星图用：每个星系里有各种服务的 NPC 空间站各有几个（map-universe.json 的 services）。
 *
 * 空间站的服务由它的运营类型（stationOperations）决定。有两种 SDE 几乎给每个空间站都写了，实际要看所有者：
 *  - 民兵办公室：只有参加势力战争的势力（factions 里有 militiaCorporationID）的空间站有；
 *  - 安全办公室：只有低安里 CONCORD 和 DED 的空间站有，共 45 个
 *    （CCP 官方文章 WantToTrade: Tags for Security Status，按这里的规则算出来正好 45 个）。
 */

/** 顺序就是输出里的列，要和 src/shared/route/universe.ts 的 STATION_SERVICES 一致；值是 stationServices 的 ID */
const SERVICES = {
  cloneBay: [10, 24],
  manufacturing: [14],
  insurance: [21],
  science: [15],
  repair: [13],
  militiaOffice: [26],
  reprocessing: [5],
  securityOffice: [27],
};
const CONCORD_ASSEMBLY = 500006;

/**
 * @param {{
 *   stations: { solarSystemID: number, operationID?: number, ownerID?: number }[],
 *   operations: Map<number, number[]>,
 *   corporationFaction: Map<number, number>,
 *   militiaFactions: Set<number>,
 *   security: Map<number, number>,
 * }} source
 * @returns {number[][]} [星系, 各种服务的空间站数…]
 */
export function countSystemServices({ stations, operations, corporationFaction, militiaFactions, security }) {
  const isLow = (system) => {
    const value = security.get(system) ?? 0;
    return value > 0 && value < 0.45;
  };
  const counts = new Map();
  for (const { solarSystemID, operationID, ownerID } of stations) {
    const offered = operations.get(operationID) ?? [];
    const faction = corporationFaction.get(ownerID) ?? 0;
    const row = counts.get(solarSystemID) ?? Object.keys(SERVICES).map(() => 0);
    Object.entries(SERVICES).forEach(([name, ids], column) => {
      if (!ids.some((id) => offered.includes(id))) return;
      if (name === 'militiaOffice' && !militiaFactions.has(faction)) return;
      if (name === 'securityOffice' && !(faction === CONCORD_ASSEMBLY && isLow(solarSystemID))) return;
      row[column]++;
    });
    counts.set(solarSystemID, row);
  }
  return [...counts].sort((a, b) => a[0] - b[0]).map(([id, row]) => [id, ...row]);
}

/** 恒星类型名里的光谱型，例如 “Sun K7 (Orange)” → K；认不出时为空 */
export const starClass = (typeName) => /\b([OBAFGKM])\d/.exec(typeName ?? '')?.[1] ?? '';
