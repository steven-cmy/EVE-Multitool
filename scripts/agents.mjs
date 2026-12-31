/**
 * 代理人和史诗任务的索引，全部来自 SDE：
 *  - agents.json：每个代理人的军团、位置、等级、部门、种类、能不能找人、教哪些科研领域，不含名字；
 *  - agent-names-<语言>.json：名字，顺序和 agents.json 的一样。各语言分开，页面只下载要用的；
 *  - epic-arcs.json：史诗任务每条线的步骤、分支和每一步找谁。
 */

/** 有译名的语言；其余语言用英文名，个别不同的写在 agents.json 的 names 里 */
export const NAME_LANGS = ['en', 'zh', 'ja', 'ko'];
const JITA = 30000142;
/** agentTypes 里的科研代理人（ResearchAgent） */
const RESEARCH = 4;
/** 数据核心的物品组 */
const DATACORES = 333;

/**
 * 科研领域（技能）→ { name, datacoreID }。数据核心第一个需要的技能就是它的领域。
 * 参数都是 build-sde-index.mjs 里现成的，只含已发布的物品。
 *
 * @param searchTypes [typeID, en, zh, groupID, marketGroupID, 各语言名称, …][]
 * @param skillUsers 技能 → [typeID, 等级, typeID, 等级, …]
 */
export function researchFields(searchTypes, skillUsers) {
  const datacores = new Set(searchTypes.filter((row) => row[3] === DATACORES).map((row) => row[0]));
  return new Map(
    searchTypes.map((row) => {
      const users = skillUsers[row[0]] ?? [];
      const datacoreID = users.find((id, i) => i % 2 === 0 && datacores.has(id)) ?? 0;
      return [row[0], { name: row[5], datacoreID }];
    }),
  );
}

/** 从吉他能靠星门走到的星系 */
export function reachableSystems(edges, from = JITA) {
  const near = new Map();
  for (const [a, b] of edges) {
    near.set(a, [...(near.get(a) ?? []), b]);
    near.set(b, [...(near.get(b) ?? []), a]);
  }
  const seen = new Set([from]);
  for (const system of seen) for (const next of near.get(system) ?? []) seen.add(next);
  return seen;
}

/**
 * agents 的一行：[代理人, 军团, 位置, 等级, 部门, 种类（agentTypes）, 1 = 能找人]。
 * 位置大于 0 是空间站；小于 0 是太空里的一处信标，去掉负号对应 sites 的编号。
 * 太空代理人的 locationID 是另一处空间站，不能用。
 *
 * 两种不收：走不到的星系（Jove 星域和 CCP 自己用的 Polaris）里的；
 * 英文名用小写字母开头的，都是 CCP 的测试内容（exploration test、test dude blah 等）。
 */
export function buildAgents({ characters, agentsInSpace, stations, corporationFaction, divisions, edges, fields }) {
  const reachable = reachableSystems(edges);
  const stationSystem = new Map(stations.map((row) => [row.stationID, row.solarSystemID]));
  const space = new Map(agentsInSpace.map((row) => [row.agentID, row]));
  const sites = new Map();
  const kept = [];
  const research = [];
  for (const row of [...characters].sort((a, b) => a.characterID - b.characterID)) {
    const { characterID, corporationID, locationID, agent } = row;
    if (!agent || /^[a-z]/.test(row.name.en)) continue;
    const spot = space.get(characterID);
    const system = spot ? spot.solarSystemID : stationSystem.get(locationID);
    if (!reachable.has(system)) continue;
    if (spot) sites.set(spot.dungeonID, system);
    if (agent.agentTypeID === RESEARCH) {
      // 没有发布的领域（超网络科学）不写
      const skills = (row.skills ?? []).map(({ typeID }) => typeID).filter((id) => fields.has(id));
      research.push([characterID, ...skills.sort((a, b) => a - b)]);
    }
    kept.push([
      row,
      [
        characterID,
        corporationID,
        spot ? -spot.dungeonID : locationID,
        agent.level,
        agent.divisionID,
        agent.agentTypeID,
        agent.isLocator ? 1 : 0,
      ],
    ]);
  }
  const byID = (a, b) => a[0] - b[0];
  const taught = new Set(research.flatMap((row) => row.slice(1)));
  return {
    agents: kept.map(([, agent]) => agent),
    /** [军团, 势力] */
    corporations: [...new Set(kept.map(([row]) => row.corporationID))]
      .map((id) => [id, corporationFaction.get(id) ?? 0])
      .sort(byID),
    /** [部门, 各语言名称] */
    divisions: divisions.map((row) => [row.divisionID, row.name]).sort(byID),
    /** [信标编号, 星系]；以后有了坐标，接在后面写 x, y, z（米） */
    sites: [...sites].sort(byID),
    /** 科研代理人：[代理人, 领域（技能）…] */
    research,
    /** [领域（技能）, 对应的数据核心（没有是 0）, 领域的各语言名称] */
    fields: [...fields]
      .filter(([id]) => taught.has(id))
      .map(([id, { name, datacoreID }]) => [id, datacoreID, name])
      .sort(byID),
    /** [代理人, 和英文不同的其他语言名字] */
    names: kept.flatMap(([{ characterID, name }]) => {
      const other = Object.entries(name).filter(
        ([lang, text]) => !NAME_LANGS.includes(lang) && text !== name.en,
      );
      return other.length ? [[characterID, Object.fromEntries(other)]] : [];
    }),
    byLang: Object.fromEntries(
      NAME_LANGS.map((lang) => [lang, kept.map(([{ name }]) => name[lang] ?? name.en)]),
    ),
  };
}

/** SDE 的每条记录第一个字段就是它的编号，嵌套的也一样 */
export const keyOf = (record) => Object.values(record)[0];

/** 史诗任务里用到的任务编号 */
export const arcMissionIDs = (arcs) =>
  new Set(arcs.flatMap((arc) => arc.missions.map((step) => keyOf(step))));

/**
 * 每一步的种类：site 要去一处任务地点（dungeonID），courier 是送东西，其余是对话。
 *
 * @param missions 任务编号 → missions 表的记录
 */
export function buildEpicArcs(arcs, missions) {
  return arcs
    .map((arc) => ({
      id: keyOf(arc),
      name: arc.name,
      factionID: arc.factionID,
      // 单位是分钟；新飞行员课程写的是 1，等于没有
      restartDays: arc.arcRestartInterval >= 1440 ? arc.arcRestartInterval / 1440 : undefined,
      steps: arc.missions.map((step) => {
        const id = keyOf(step);
        const mission = missions.get(id);
        const dungeonID = mission?.killMission?.dungeonID;
        return {
          id,
          name: mission?.name ?? {},
          agentID: step.agentID,
          kind: dungeonID ? 'site' : mission?.courierMission ? 'courier' : 'talk',
          dungeonID,
          next: step.nextMissions ?? [],
        };
      }),
    }))
    .sort((a, b) => a.id - b.id);
}
