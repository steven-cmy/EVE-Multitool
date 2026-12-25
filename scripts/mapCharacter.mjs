/**
 * 生成 public/sde/map-character.json：星图“我的”一组里要用到、SDE 整表太大或太散的数据。
 * - agents：[星系, 军团, 等级, ...代理人 ID]，只收普通任务代理人（agentTypes 的 BasicAgent）；
 *   研究、剧情、势力战争、史诗任务等代理人另有条件，不收；
 * - corporations：[军团, 势力]，只有上面出现的军团；
 * - contraband：[物品, 势力, 没收的最低安全等级, 攻击的最低安全等级]。
 */
const BASIC_AGENT = 2;

export function buildMapCharacter({
  characters,
  agentsInSpace,
  stations,
  corporationFaction,
  contraband,
}) {
  const stationSystem = new Map(stations.map((row) => [row.stationID, row.solarSystemID]));
  const spaceSystem = new Map(agentsInSpace.map((row) => [row.agentID, row.solarSystemID]));
  const groups = new Map();
  for (const { characterID, corporationID, locationID, agent } of characters) {
    if (agent?.agentTypeID !== BASIC_AGENT) continue;
    const system = spaceSystem.get(characterID) ?? stationSystem.get(locationID);
    if (!system) continue;
    const key = `${system}:${corporationID}:${agent.level}`;
    if (!groups.has(key)) groups.set(key, [system, corporationID, agent.level]);
    groups.get(key).push(characterID);
  }
  const agents = [...groups.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const corporations = [...new Set(agents.map((row) => row[1]))]
    .sort((a, b) => a - b)
    .map((id) => [id, corporationFaction.get(id) ?? 0]);
  return {
    agents,
    corporations,
    contraband: contraband.flatMap(({ typeID, factions = [] }) =>
      factions.map((row) => [typeID, row.factionID, row.confiscateMinSec, row.attackMinSec]),
    ),
  };
}
