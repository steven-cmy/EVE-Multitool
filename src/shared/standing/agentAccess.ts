/** 代理人现在给不给任务：按代理人、军团、势力三者的声望和社交技能判断，星图和代理人页共用 */
export const SOCIAL_SKILLS = { diplomacy: 3357, connections: 3359, criminal: 3361 } as const;
/** 用犯罪关系研究而不是关系学的势力：古斯塔斯、天使、血袭者、萨沙、天蛇 */
const CRIMINAL_FACTIONS = new Set([500010, 500011, 500012, 500019, 500020]);
/** 2–5 级代理人要求的声望，代理人、军团、势力有一个达到即可；1 级什么声望都行 */
const AGENT_STANDING = [0, 0, 1, 3, 5, 7];
/** 三者有一个不高于它，就只能找 1 级代理人 */
const HOSTILE = -2;
/** 研究代理人（1–4 级）要求的声望 */
const RESEARCH_STANDING = [-2, -2, 1, 3, 5, 7];
/** 研究代理人靠势力声望时，军团声望最多可以比要求低这么多 */
const RESEARCH_CORPORATION_SLACK = 2;

export interface AgentLike {
  id: number;
  corporationID: number;
  /** 0 = 军团不属于任何势力 */
  factionID: number;
  level: number;
  /** 研究代理人（'research'）的条件不同，其余都按普通代理人算 */
  kind?: string;
}
export interface SocialState {
  /** 代理人、军团、势力 → 声望，不含技能加成 */
  standings: ReadonlyMap<number, number>;
  /** 技能等级，没学过的是 0 */
  skill: (typeID: number) => number;
}
export interface AgentAccess {
  open: boolean;
  /** 离要求还差多少，能接时是 0；声望太低、多少都不给任务时没有 */
  gap?: number;
}

/**
 * 规则取自 EVE University Wiki「Agent」。研究代理人还要求科学原理 V 和对应的科学技能，这里只看声望。
 */
export function agentAccess(
  { id, corporationID, factionID, level, kind }: AgentLike,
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
  const corporation = effective(corporationID);
  const faction = effective(factionID);
  const hostile = level > 1 && Math.min(effective(id), corporation, faction) <= HOSTILE;
  if (hostile) return { open: false };
  if (kind === 'research') {
    // 军团够，或者势力够而且军团不低太多；代理人自己的声望不算
    const wanted = RESEARCH_STANDING[level]!;
    const gap = Math.max(
      0,
      Math.min(
        wanted - corporation,
        Math.max(wanted - faction, wanted - RESEARCH_CORPORATION_SLACK - corporation),
      ),
    );
    return { open: gap === 0, gap };
  }
  if (level === 1) return { open: true, gap: 0 };
  const best = Math.max(effective(id), corporation, faction);
  const gap = Math.max(0, AGENT_STANDING[level]! - best);
  return { open: gap === 0, gap };
}
