/** 代理人现在给不给任务：按代理人、军团、势力三者的声望和社交技能判断，星图和代理人页共用 */
export const SOCIAL_SKILLS = { diplomacy: 3357, connections: 3359, criminal: 3361 } as const;
/** 用犯罪关系研究而不是关系学的势力：古斯塔斯、天使、血袭者、萨沙、天蛇 */
const CRIMINAL_FACTIONS = new Set([500010, 500011, 500012, 500019, 500020]);
/** 1–5 级代理人要求的声望，代理人、军团、势力有一个达到即可；1 级没有要求 */
const AGENT_STANDING = [-Infinity, -Infinity, 1, 3, 5, 7];
/** 三者有一个不高于它，就只能找 1 级代理人；代理人本身不高于它则都不行 */
const HOSTILE = -2;

export interface AgentLike {
  id: number;
  corporationID: number;
  /** 0 = 军团不属于任何势力 */
  factionID: number;
  level: number;
}
export interface SocialState {
  /** 代理人、军团、势力 → 声望，不含技能加成 */
  standings: ReadonlyMap<number, number>;
  /** 技能等级，没学过的是 0 */
  skill: (typeID: number) => number;
}
export interface AgentAccess {
  open: boolean;
  /** 三者里最高的离要求还差多少，能接时是 0；声望太低、多少都不给任务时没有 */
  gap?: number;
}

export function agentAccess(
  { id, corporationID, factionID, level }: AgentLike,
  { standings, skill }: SocialState,
): AgentAccess {
  const friendly = CRIMINAL_FACTIONS.has(factionID)
    ? SOCIAL_SKILLS.criminal
    : SOCIAL_SKILLS.connections;
  const effective = (target: number) => {
    const base = standings.get(target) ?? 0;
    if (!base) return 0;
    return base + (10 - base) * 0.04 * skill(base > 0 ? friendly : SOCIAL_SKILLS.diplomacy);
  };
  const own = effective(id);
  const all = level === 1 ? [own] : [own, effective(corporationID), effective(factionID)];
  if (Math.min(...all) <= HOSTILE) return { open: false };
  const gap = Math.max(0, AGENT_STANDING[level]! - Math.max(...all));
  return { open: gap === 0, gap };
}
