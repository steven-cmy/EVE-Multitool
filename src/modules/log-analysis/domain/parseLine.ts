import { COLOR, DIRECTION_WORDS, QUALITY_WORDS } from './vocab';
import { firstColor, parseActor, toPlain } from './markup';
import type { EventKind, EwarType, LogActor, LogEvent, RepLayer } from './types';

export type LineResult =
  | { ok: true; event: Omit<LogEvent, 't' | 'seq'> }
  | { ok: false; template: string };

const num = (s: string) => Number(s.replace(/[,，]/g, ''));
/** 去掉数字，作为“未识别模板”的键，避免每个数值各算一种。 */
const template = (plain: string) => plain.replace(/\d[\d,]*/g, 'N').slice(0, 100);

const ok = (kind: EventKind, rest: Partial<Omit<LogEvent, 't' | 'seq' | 'kind'>> = {}): LineResult => ({
  ok: true,
  event: { kind, ...rest },
});

const REP_LAYERS: Record<string, RepLayer | 'cap'> = {
  'shield boosted': 'shield',
  'armor repaired': 'armor',
  'hull repaired': 'hull',
  'capacitor transmitted': 'cap',
};

const ZH_REP_LAYERS: Record<string, RepLayer | 'cap'> = {
  装甲维修: 'armor',
  结构维修: 'hull',
  护盾回充增: 'shield',
  电容传输: 'cap',
};

/** 把 “X - 模块” 拆开；没有模块段时 module 为空。 */
function splitModule(s: string): { head: string; module?: string } {
  const i = s.lastIndexOf(' - ');
  if (i < 0) return { head: s };
  const module = s.slice(i + 3).trim();
  return { head: s.slice(0, i).trim(), module: module || undefined };
}

/**
 * 目标名本身可能含 " - "（建筑名如 `J123456 - 某建筑[TICK](Athanor)`），不能直接按 " - " 切。
 * 带标记的目标以 `](舰船)` 或 `↹` 结尾，据此找目标的结束位置；NPC 名不含 " - "，取第一段。
 */
function splitTarget(parts: string[]): { target: string; module?: string } {
  for (let k = 0; k < parts.length; k++) {
    const cand = parts.slice(0, k + 1).join(' - ');
    if (/(\]\([^)]*\)|↹)$/.test(cand)) return { target: cand, module: parts.slice(k + 1).join(' - ') || undefined };
  }
  return { target: parts[0], module: parts.slice(1).join(' - ') || undefined };
}

/** 无人机 “X belonging to Y”。 */
/** 中文无人机写作“主人的无人机名”，且武器段就是无人机名：`KoffinsHero的Warrior II*` + `Warrior II*`。 */
function zhOwner(s: string, module?: string): LogActor {
  if (module) {
    const i = s.lastIndexOf(`的${module}`);
    if (i > 0 && i + 1 + module.length === s.length) return { ...parseActor(module), owner: s.slice(0, i).trim() };
  }
  return actorWithOwner(s);
}

function actorWithOwner(plain: string): LogActor {
  const m = /^(.+?) belonging to (.+)$/.exec(plain);
  if (!m) return parseActor(plain);
  return { ...parseActor(m[1]), owner: m[2].trim() };
}

/**
 * 解析一条 combat 行的正文（时间戳与 `(combat)` 之后的部分，含富文本）。
 * 只识别真样本里见过的写法；其余返回 `ok:false` 并给出模板，由调用方计数上报，绝不猜。
 */
export function parseCombatBody(raw: string): LineResult {
  const plain = toPlain(raw);
  const color = firstColor(raw);
  let m: RegExpExecArray | null;

  // 伤害：`N to|from 目标 [- 武器] - 等级`；中文 `N 对|来自 …`
  m = /^(\d[\d,]*) (to|from|对|来自) (.+)$/.exec(plain);
  if (m) {
    const dir = DIRECTION_WORDS[m[2]];
    // 新增的 “(N deflected)”：目标是建筑时，武器和等级会重复一遍
    const defl = /^(.*?) \((\d[\d,]*) deflected\)$/.exec(m[3]);
    const parts = (defl ? defl[1] : m[3]).split(' - ');
    const n = parts.length;
    if (defl && n >= 4 && parts[n - 1] === parts[n - 3] && parts[n - 2] === parts[n - 4]) parts.length -= 2;
    let quality;
    if (parts.length > 1 && parts[parts.length - 1] in QUALITY_WORDS) {
      quality = QUALITY_WORDS[parts.pop() as string];
    } else if (parts.length > 1) {
      // 等级词不在词表里：整行进“未识别”，把那个词报出来
      return { ok: false, template: template(`quality? ${parts[parts.length - 1]}`) };
    }
    const { target, module } = splitTarget(parts);
    return ok(dir === 'out' ? 'dmgOut' : 'dmgIn', {
      amount: num(m[1]),
      quality,
      ...(defl ? { deflected: num(defl[2]) } : {}),
      who: actorWithOwner(target),
      module,
    });
  }

  // Miss（英）：`Your X misses Y completely - X`、`Y misses you completely`
  m = /^Your (.+?) misses (.+?) completely(?: - (.+))?$/.exec(plain);
  if (m) return ok('missOut', { who: parseActor(m[2]), module: m[3] ?? m[1] });
  m = /^(.+?) misses you completely(?: - (.+))?$/.exec(plain);
  if (m) return ok('missIn', { who: actorWithOwner(m[1]), module: m[2] });
  // Miss（中）：`你的X完全没有打中Y - X`、`Y完全没有打中你`
  m = /^你的(?:一组)?(.+?)完全没有(?:打中|击中)(.+?)(?: - (.+))?$/.exec(plain);
  if (m) return ok('missOut', { who: parseActor(m[2]), module: m[3] ?? m[1] });
  m = /^(.+?)完全没有(?:打中|击中)你(?: - (.+))?$/.exec(plain);
  if (m) return ok('missIn', { who: zhOwner(m[1], m[2]), module: m[2] });

  // 能量：中和靠色码区分方向（出 ff7fffff / 入 ffe57f7f），汲取靠 from/to
  m = /^(\d[\d,]*) GJ ?(?:energy neutralized|能量中和) ?(.+?)$/.exec(plain);
  if (m) {
    const kind = color === COLOR.neutOut ? 'neutOut' : color === COLOR.neutIn ? 'neutIn' : undefined;
    if (kind) {
      const { head, module } = splitModule(m[2]);
      return ok(kind, { amount: num(m[1]), who: parseActor(head), module });
    }
    return { ok: false, template: template(`neut-color? ${color}`) };
  }
  m = /^([+-]?\d[\d,]*) GJ energy drained (from|to) (.+?)$/.exec(plain);
  if (m) {
    const { head, module } = splitModule(m[3]);
    return ok(m[2] === 'from' ? 'nosOut' : 'nosIn', {
      amount: Math.abs(num(m[1])),
      who: parseActor(head),
      module,
    });
  }

  // 吸取（中）：`+N GJ …被从 X …`（吸到）、`-N GJ …被吸取到 X …`（被吸走）。
  // 格式参考：PELD 的中文关键词（只取句式事实）；没有带电量的真实中文样本，句式其余部分按宽松匹配。
  m = /^([+-]?\d[\d,]*)\D*?(被从|被吸取到) ?(.+?)$/.exec(plain);
  if (m) {
    const { head, module } = splitModule(m[3]);
    return ok(m[2] === '被从' ? 'nosOut' : 'nosIn', { amount: Math.abs(num(m[1])), who: parseActor(head), module });
  }

  // 远程维修/电容（中）：至=给出，由=收到；传电收到写作“远程电容传输量由”。格式参考：PELD
  m = /^(\d[\d,]*) ?远程(装甲维修量|结构维修量|护盾回充增量|电容传输量?)(至|由) ?(.+?)$/.exec(plain);
  if (m) {
    const layer = ZH_REP_LAYERS[m[2].replace(/量$/, '')];
    const incoming = m[3] === '由';
    const { head, module } = splitModule(m[4]);
    const who = parseActor(head);
    if (layer === 'cap') return ok(incoming ? 'capIn' : 'capOut', { amount: num(m[1]), who, module });
    return ok(incoming ? 'repIn' : 'repOut', { amount: num(m[1]), layer, who, module });
  }

  // 远程维修/电容：by=收到，to=给出
  m = /^(\d[\d,]*) remote (shield boosted|armor repaired|hull repaired|capacitor transmitted) (by|to) (.+?)$/.exec(plain);
  if (m) {
    const layer = REP_LAYERS[m[2]];
    const incoming = m[3] === 'by';
    const { head, module } = splitModule(m[4]);
    const who = parseActor(head);
    if (layer === 'cap') return ok(incoming ? 'capIn' : 'capOut', { amount: num(m[1]), who, module });
    return ok(incoming ? 'repIn' : 'repOut', { amount: num(m[1]), layer, who, module });
  }

  // 点/断跃（英）：from X to you! / from you to X
  m = /^Warp (scramble|disruption) attempt from (.+?) to (.+?)!?$/.exec(plain);
  if (m) {
    const ewar: EwarType = m[1] === 'scramble' ? 'scram' : 'disrupt';
    if (m[3] === 'you') return ok('ewarIn', { ewar, who: parseActor(m[2]) });
    if (m[2] === 'you') return ok('ewarOut', { ewar, who: parseActor(m[3]) });
    return ok('ewarOther', { ewar, who: parseActor(m[2]), victim: parseActor(m[3]) });
  }
  // 点/断跃（中）：`[来自 ]X 试图跃迁扰频|扰断 Y`、`你试图跃迁扰频|扰断 Y`（扰频=scramble，扰断=disrupt）
  m = /^你试图跃迁(扰频|扰断) (.+?)$/.exec(plain);
  if (m) return ok('ewarOut', { ewar: m[1] === '扰频' ? 'scram' : 'disrupt', who: parseActor(m[2]) });
  m = /^(?:来自 )?(.+?) 试图跃迁(扰频|扰断) (.+?)！?$/.exec(plain);
  if (m) {
    const ewar: EwarType = m[2] === '扰频' ? 'scram' : 'disrupt';
    return m[3] === '你' ? ok('ewarIn', { ewar, who: parseActor(m[1]) }) : ok('ewarOther', { ewar, who: parseActor(m[1]), victim: parseActor(m[3]) });
  }
  // ECM
  m = /^You're jammed by (.+?)$/.exec(plain);
  if (m) {
    const { head, module } = splitModule(m[1]);
    return ok('ewarIn', { ewar: 'ecm', who: parseActor(head), module });
  }
  // 群体干扰（Burst Jammer）：`Your target locks broken by X - 模块`
  m = /^Your target locks broken by (.+?)$/.exec(plain);
  if (m) {
    const { head, module } = splitModule(m[1]);
    return ok('ewarIn', { ewar: 'ecm', who: parseActor(head), module });
  }
  // 我方 ECM 干扰了对方：`Ship ↹ jammed - 模块`（方向按文字推断：被干扰的是名字所指者）
  m = /^(.+?) jammed - (.+)$/.exec(plain);
  if (m) return ok('ewarOut', { ewar: 'ecm', who: parseActor(m[1]), module: m[2] });

  return { ok: false, template: template(plain) };
}

/** 赏金行：`(bounty) N ISK added to next bounty payout`。 */
export function parseBountyBody(raw: string): LineResult {
  const plain = toPlain(raw);
  const m = /^([\d,]+) (?:ISK added to next bounty payout|星币添加到下一次赏金支付)/.exec(plain);
  if (m) return ok('bounty', { amount: num(m[1]) });
  return { ok: false, template: template(plain) };
}
