import type { Localized } from '@/core/sde/types';

/** public/sde/epic-arcs.json，由 scripts/agents.mjs 生成 */
export interface EpicStep {
  /** 任务编号 */
  id: number;
  name: Localized;
  agentID: number;
  kind: 'site' | 'courier' | 'talk';
  /** 任务地点，以后链到副本攻略 */
  dungeonID?: number;
  next: number[];
}
export interface EpicArc {
  id: number;
  name: Localized;
  /** 新飞行员课程没有 */
  factionID?: number;
  restartDays?: number;
  steps: EpicStep[];
}
export interface EpicArcsFile {
  release: string;
  arcs: EpicArc[];
}

/** 中间没有分支的一串步骤 */
export interface ArcSegment {
  /** 从 1 开始，页面上写“第 n 段” */
  number: number;
  /** 离开头最远隔几段；同一个数的并排画 */
  row: number;
  steps: EpicStep[];
  /** 接下来的段；多于一个时选一个 */
  next: number[];
}

const lastOf = (chain: readonly EpicStep[]): EpicStep => chain[chain.length - 1]!;

/** 把一条线切成段：前面不是正好一步，或前一步有分支的，从它开始新的一段 */
export function arcSegments({ steps }: EpicArc): ArcSegment[] {
  const byID = new Map(steps.map((step) => [step.id, step]));
  const before = new Map(steps.map(({ id }) => [id, [] as EpicStep[]]));
  for (const step of steps) for (const id of step.next) before.get(id)!.push(step);
  const heads = steps.filter(({ id }) => {
    const [only, ...more] = before.get(id)!;
    return !only || more.length > 0 || only.next.length > 1;
  });
  const isHead = new Set(heads.map(({ id }) => id));
  const chains = heads.map((head) => {
    const chain = [head];
    for (let last = head; last.next.length === 1 && !isHead.has(last.next[0]!);) {
      last = byID.get(last.next[0]!)!;
      chain.push(last);
    }
    return chain;
  });
  const chainOf = new Map(chains.map((chain) => [chain[0]!.id, chain]));
  const rows = new Map<number, number>();
  const rowOf = (head: number): number => {
    const known = rows.get(head);
    if (known !== undefined) return known;
    const above = chains.filter((chain) => lastOf(chain).next.includes(head));
    const row = above.length ? 1 + Math.max(...above.map((chain) => rowOf(chain[0]!.id))) : 0;
    rows.set(head, row);
    return row;
  };
  const ordered = [...chainOf.keys()].sort((a, b) => rowOf(a) - rowOf(b));
  const numberOf = new Map(ordered.map((head, i) => [head, i + 1]));
  return ordered.map((head) => {
    const chain = chainOf.get(head)!;
    return {
      number: numberOf.get(head)!,
      row: rowOf(head),
      steps: chain,
      next: lastOf(chain).next.map((id) => numberOf.get(id)!),
    };
  });
}
