import type { Tagged } from './pairing';
import type { Player } from './players';
import { effectiveDamage } from './structureCaps';
import { targetKey } from './targets';

/** 每个目标（敌方实体）上的分别统计：我方对它的输出、它对我方的输出、电容与点。 */
export interface TargetDetail {
  key: string;
  first: number;
  last: number;
  /** 全队对它的有效伤害，及各玩家贡献。 */
  dmgOut: number;
  dmgOutBy: Map<string, number>;
  /** 它对我方造成的伤害，及打的是哪位玩家。 */
  dmgIn: number;
  dmgInBy: Map<string, number>;
  /** 我方毁电 / 吸电（吸到的量）/ 被它毁电 / 被它吸走（GJ）。 */
  neutOut: number;
  nosOut: number;
  neutIn: number;
  nosIn: number;
  /** 我方对它的点（扰频、扰断）区间，毫秒；每段是连续的点住。 */
  pinned: { start: number; end: number; type: 'scram' | 'disrupt' }[];
  /** 它对我方的点，区间同上。 */
  pinnedBy: { start: number; end: number; type: 'scram' | 'disrupt' }[];
  /** 队友或第三方对它的点（日志里的“X 试图跃迁扰频 Y”，X 不是日志所有者）。 */
  pinnedByOthers: { start: number; end: number; type: 'scram' | 'disrupt'; by: string }[];
  /** 我方被它 ECM / 它被我方 ECM 的次数。 */
  ecmOut: number;
  ecmIn: number;
}

const newDetail = (key: string, t: number): TargetDetail => ({
  key, first: t, last: t, dmgOut: 0, dmgOutBy: new Map(), dmgIn: 0, dmgInBy: new Map(),
  neutOut: 0, nosOut: 0, neutIn: 0, nosIn: 0, pinned: [], pinnedBy: [], pinnedByOthers: [], ecmOut: 0, ecmIn: 0,
});
const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

/**
 * 按目标汇总。`events` 用各角色自己的全部事件。点的区间按“相邻事件间隔不超过 gapMs 就算连续”合并，
 * 与控制区间同一口径（点只有逐周期的尝试行，没有结束行，区间长度是估算）。
 */
/** 名字比较用：去掉括号和多余空格（中文日志里点的对象写成“玩家 船型”，伤害行写成“玩家[军团](船型)”）。 */
const norm = (s: string): string => s.replace(/\[[^\]]*\]/g, '').replace(/[()]/g, '').replace(/\s+/g, ' ').trim();

export function detailByTarget(events: Tagged[], players: Player[], gapMs = 5000): TargetDetail[] {
  const owner = new Map<string, string>();
  for (const p of players) for (const c of p.characters) owner.set(c, p.id);
  const map = new Map<string, TargetDetail>();
  const open = new Map<string, { start: number; end: number; type: 'scram' | 'disrupt' }>();
  const ordered = [...events].sort((a, b) => a.event.t - b.event.t || a.event.seq - b.event.seq);
  const others: Tagged['event'][] = [];
  for (const { char, event: e } of ordered) {
    if (e.kind === 'ewarOther') {
      others.push(e);
      continue;
    }
    if (!e.who) continue;
    const key = targetKey(e.who);
    const pid = owner.get(char) ?? char;
    const get = () => {
      let d = map.get(key);
      if (!d) map.set(key, (d = newDetail(key, e.t)));
      d.first = Math.min(d.first, e.t);
      d.last = Math.max(d.last, e.t);
      return d;
    };
    switch (e.kind) {
      case 'dmgOut': { const d = get(); const v = effectiveDamage(e); d.dmgOut += v; add(d.dmgOutBy, pid, v); break; }
      case 'dmgIn': { const d = get(); const v = effectiveDamage(e); d.dmgIn += v; add(d.dmgInBy, pid, v); break; }
      case 'neutOut': get().neutOut += e.amount ?? 0; break;
      case 'nosOut': get().nosOut += e.amount ?? 0; break;
      case 'neutIn': get().neutIn += e.amount ?? 0; break;
      case 'nosIn': get().nosIn += e.amount ?? 0; break;
      case 'ewarOut':
      case 'ewarIn': {
        const d = get();
        const out = e.kind === 'ewarOut';
        if (e.ewar === 'ecm') {
          if (out) d.ecmOut++;
          else d.ecmIn++;
        } else if (e.ewar === 'scram' || e.ewar === 'disrupt') {
          const ok = `${key}|${char}|${out}|${e.ewar}`;
          const cur = open.get(ok);
          if (cur && e.t - cur.end <= gapMs) cur.end = e.t;
          else {
            const seg = { start: e.t, end: e.t, type: e.ewar };
            open.set(ok, seg);
            (out ? d.pinned : d.pinnedBy).push(seg);
          }
        }
        break;
      }
      default: break;
    }
  }
  // 第三方（队友或 NPC）对目标的点：只并到已经出现过的目标上，避免把队友列成目标
  const known = new Map<string, TargetDetail>();
  for (const d of map.values()) known.set(norm(d.key), d);
  const pinOpen = new Map<string, { start: number; end: number; type: 'scram' | 'disrupt'; by: string }>();
  for (const e of others) {
    if (!e.victim || !e.who || (e.ewar !== 'scram' && e.ewar !== 'disrupt')) continue;
    const d = known.get(norm(targetKey(e.victim))) ?? known.get(norm(e.victim.name));
    if (!d) continue;
    const ok = `${d.key}|${e.who.name}|${e.ewar}`;
    const cur = pinOpen.get(ok);
    if (cur && e.t - cur.end <= gapMs) cur.end = e.t;
    else {
      const seg = { start: e.t, end: e.t, type: e.ewar, by: e.who.name };
      pinOpen.set(ok, seg);
      d.pinnedByOthers.push(seg);
    }
  }
  return [...map.values()].sort((a, b) => b.dmgOut + b.dmgIn - (a.dmgOut + a.dmgIn) || b.last - a.last);
}

/**
 * 实时用：从每秒桶得到同样形状的统计。桶里没有“谁打了我方”，所以 dmgIn 恒为 0；
 * 桶里的对方名只有名字没有舰船，按“名字”或“名字 (舰船)”并到已有的目标键上。
 */
export function detailFromBins(bins: import('./bins').SecondBin[], gapSec = 5): TargetDetail[] {
  const map = new Map<string, TargetDetail>();
  for (const b of bins) for (const k of Object.keys(b.dmgOut)) if (!map.has(k)) map.set(k, newDetail(k, b.t * 1000));
  const resolve = (name: string, ms: number): TargetDetail => {
    let d = map.get(name);
    if (!d) for (const v of map.values()) if (v.key.startsWith(`${name} (`)) { d = v; break; }
    if (!d) map.set(name, (d = newDetail(name, ms)));
    return d;
  };
  const open = new Map<string, { start: number; end: number; type: 'scram' | 'disrupt' }>();
  const ordered = [...bins].sort((a, b) => a.t - b.t);
  for (const b of ordered) {
    const ms = b.t * 1000;
    for (const [k, v] of Object.entries(b.dmgOut)) {
      const d = map.get(k)!;
      d.dmgOut += v;
      add(d.dmgOutBy, b.char, v);
      d.first = Math.min(d.first, ms);
      d.last = Math.max(d.last, ms);
    }
    for (const c of b.ctl) {
      const d = resolve(c.other, ms);
      d.first = Math.min(d.first, ms);
      d.last = Math.max(d.last, ms);
      if (c.type === 'neut') d[c.dir === 'out' ? 'neutOut' : 'neutIn'] += c.gj;
      else if (c.type === 'nos') d[c.dir === 'out' ? 'nosOut' : 'nosIn'] += c.gj;
      else if (c.type === 'ecm') d[c.dir === 'out' ? 'ecmOut' : 'ecmIn'] += c.n;
      else if (c.type === 'scram' || c.type === 'disrupt') {
        const ok = `${d.key}|${b.char}|${c.dir}|${c.type}`;
        const cur = open.get(ok);
        if (cur && ms - cur.end <= gapSec * 1000) cur.end = ms;
        else {
          const seg = { start: ms, end: ms, type: c.type };
          open.set(ok, seg);
          (c.dir === 'out' ? d.pinned : d.pinnedBy).push(seg);
        }
      }
    }
  }
  return [...map.values()].sort((a, b) => b.dmgOut + b.neutOut + b.nosOut - (a.dmgOut + a.neutOut + a.nosOut) || b.last - a.last);
}
