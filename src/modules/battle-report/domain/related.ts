import { isRematch, makeNode, type BattleOptions } from './battle';
import { clusterEngagements, isInternalKill, isPvpKill, killSides } from './engagement';
import { battleEnv } from './env';
import { FightJudge } from './fought';
import { partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

/** 按势力算一方时的标识；它只代表势力本身，不和任何联盟/军团连成一边 */
const isFactionSide = (side: string | undefined): side is string => !!side?.startsWith('f:');

/**
 * 这封击杀里受害方和各攻击方算哪一方：敌对势力之间按势力（和 `killSides` 同一套规则），
 * 其他人按联盟/军团。没有敌对关系数据时全部按联盟/军团。
 */
function partiesInKill(kill: BattleKill) {
  const sides = killSides(kill);
  return {
    victim: isFactionSide(sides.victim) ? sides.victim : partyKeyOf(kill.victim),
    attacker: (attacker: BattleKill['attackers'][number]): string | undefined => {
      const side = sides.attacker(attacker);
      return isFactionSide(side) ? side : partyKeyOf(attacker);
    },
  };
}

/** 实质攻击方：占这封击杀总伤害至少一成的一方，加上最后一击所属的。只由这封击杀本身决定。 */
const SIGNIFICANT_DAMAGE = 0.1;

export function significantAttackers(kill: BattleKill): Set<string> {
  const damage = new Map<string, number>();
  let total = 0;
  const heads = new Set<string>();
  const keyOf = partiesInKill(kill).attacker;
  for (const attacker of kill.attackers) {
    const party = keyOf(attacker);
    if (!party) continue;
    damage.set(party, (damage.get(party) ?? 0) + attacker.damageDone);
    total += attacker.damageDone;
    if (attacker.finalBlow) heads.add(party);
  }
  const result = new Set(heads);
  for (const [party, value] of damage) {
    if (total <= 0 ? true : value / total >= SIGNIFICANT_DAMAGE) result.add(party);
  }
  return result;
}

/** 并查集：同一封击杀里一起出手的联盟/军团是一边的 */
class Allies {
  private parent = new Map<PartyKey, PartyKey>();
  find(party: PartyKey): PartyKey {
    let root = party;
    while (this.parent.has(root) && this.parent.get(root) !== root) root = this.parent.get(root)!;
    this.parent.set(party, root);
    return root;
  }
  union(a: PartyKey, b: PartyKey): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    // 取字典序小的当代表，结果和合并顺序无关
    if (ra < rb) this.parent.set(rb, ra);
    else this.parent.set(ra, rb);
  }
}

const alliesOf = (kills: Iterable<BattleKill>): Allies => {
  const allies = new Allies();
  for (const kill of kills) {
    if (!isPvpKill(kill) || kill.zkb?.awox || isInternalKill(kill)) continue;
    const parties = [...significantAttackers(kill)].filter((party) => !isFactionSide(party));
    for (const party of parties.slice(1)) allies.union(parties[0]!, party);
  }
  return allies;
};

/**
 * 一封击杀里"哪一边打了哪一边"：受害方所在的一边 × 实质攻击方所在的各边（不含自己人）。
 * "一边"由已收集的击杀里一起出手的联盟/军团连成。
 */
function sidePairs(kill: BattleKill, allies: Allies): Set<string> {
  const pairs = new Set<string>();
  if (!isPvpKill(kill) || kill.zkb?.awox || isInternalKill(kill)) return pairs;
  const victim = partiesInKill(kill).victim;
  if (!victim) return pairs;
  const victimSide = allies.find(victim);
  for (const attacker of significantAttackers(kill)) {
    const side = allies.find(attacker);
    if (side === victimSide) continue;
    pairs.add(victimSide < side ? `${victimSide}|${side}` : `${side}|${victimSide}`);
  }
  return pairs;
}

/**
 * 战斗成员的闭包：从一些击杀出发，池子里只要有一封击杀"哪一边打了哪一边"和已收的某封相同，就收进来；
 * 新收的击杀又会连出新的"边"和新的对立关系，一直到不再增加为止。
 *
 * 为什么不会因入口不同而变：每一步都是对"已收集合"单调的运算（集合越大，连出的边越粗、收得越多），
 * 结果是包含起点的、最小的封闭集合。从起点出发的结果里已有的任何一封击杀再当起点，
 * 它带来的边和对立关系早已包含在内，所以集合不会变。不靠白名单，也不看是哪一封进来的。
 */
export function closeOverPairs(pool: BattleKill[], start: BattleKill[]): Map<number, BattleKill> {
  const members = new Map<number, BattleKill>(start.map((kill) => [kill.killmailID, kill]));
  for (let changed = true; changed;) {
    changed = false;
    const allies = alliesOf(members.values());
    const known = new Set<string>();
    for (const kill of members.values())
      for (const pair of sidePairs(kill, allies)) known.add(pair);
    for (const kill of pool) {
      if (members.has(kill.killmailID)) continue;
      if ([...sidePairs(kill, allies)].some((pair) => known.has(pair))) {
        members.set(kill.killmailID, kill);
        changed = true;
      }
    }
  }
  return members;
}

/**
 * 战斗成员：对立关系的闭包，再把成员所在的整处交火补齐（同一处、同一时间的击杀本来就是一次交火，
 * 比如我方顺手打掉的侦察舰），同样的两方隔一会儿接着打的那处也补进来（和区间查询同一条续战规则），
 * 补进来的击杀又会带来新的关系，所以几步交替做到不再增加。
 * 每一步都是对已收集合单调的运算，所以整体仍然是包含起点的最小封闭集合：成员里的任何一封再当起点，集合不变。
 */
export function closeBattle(
  pool: BattleKill[],
  start: BattleKill[],
  options?: Pick<BattleOptions, 'sameSidesGapMs'>,
): Map<number, BattleKill> {
  const judge = new FightJudge(pool, battleEnv);
  const engagements = clusterEngagements(pool, { minKills: 1 }).engagements;
  const nodes = engagements.map((engagement) => makeNode(engagement));
  let members = closeOverPairs(pool, start);
  const joined = (engagement: (typeof engagements)[number]) =>
    engagement.kills.some((kill) => members.has(kill.killmailID));
  for (;;) {
    let grew = false;
    for (const [index, engagement] of engagements.entries()) {
      const rematch = () =>
        nodes.some(
          (node) => joined(node.engagement) && isRematch(node, nodes[index]!, options, judge),
        );
      if (!joined(engagement) && !rematch()) continue;
      for (const kill of engagement.kills) {
        if (!members.has(kill.killmailID)) {
          members.set(kill.killmailID, kill);
          grew = true;
        }
      }
    }
    if (!grew) return members;
    members = closeOverPairs(pool, [...members.values()]);
  }
}
