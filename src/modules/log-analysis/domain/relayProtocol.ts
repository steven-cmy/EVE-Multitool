import type { SecondBin } from './bins';

/**
 * 实时房间的线路协议（客户端 ↔ 中转服务）。只传每秒聚合桶，不传原始日志行。
 * 房间码 8 位 base32（队员加入用）；队长令牌只用于踢人与关房，不用于加入。
 */
export const PROTOCOL_VERSION = 1;
/** 单条消息上限（字节）、每连接每秒最多条数、房间人数上限、未确认桶的客户端缓存上限（秒）。 */
export const LIMITS = { maxMessageBytes: 2048, maxMessagesPerSecond: 1, maxRoomMembers: 256, maxUnackedSeconds: 600, idleCloseSeconds: 1800, maxRoomSeconds: 21600 } as const;
export const ROOM_CODE_RE = /^[A-Z2-7]{8}$/;

export interface HelloMsg {
  type: 'hello';
  v: typeof PROTOCOL_VERSION;
  client: string;
  /** 本连接负责上传的角色键与显示名。 */
  chars: { char: string; name?: string }[];
}
export interface BinsMsg {
  type: 'bins';
  bins: SecondBin[];
}
export interface AckMsg {
  type: 'ack';
  char: string;
  /** 已收到并入账的最大 seq。 */
  upTo: number;
}
export interface GapMsg {
  type: 'gap';
  char: string;
  /** 客户端因缓存超限丢弃了 [fromT, toT] 秒内的桶。 */
  fromT: number;
  toT: number;
}
export type ClientMsg = HelloMsg | BinsMsg | GapMsg;
export type ServerMsg = AckMsg | { type: 'error'; code: 'too-large' | 'too-fast' | 'bad-room' | 'full' | 'version'; message?: string };

export const encode = (m: ClientMsg | ServerMsg): string => JSON.stringify(m);
const byteLength = (s: string): number => new TextEncoder().encode(s).length;

/** 把一批桶拆成若干条不超过上限的 `bins` 消息（单个桶过大时目标按伤害取前几名，其余并入“…”）。 */
export function splitBins(bins: SecondBin[], maxBytes: number = LIMITS.maxMessageBytes): string[] {
  const out: string[] = [];
  let cur: SecondBin[] = [];
  const flush = () => {
    if (cur.length) out.push(encode({ type: 'bins', bins: cur }));
    cur = [];
  };
  for (const b of bins) {
    const one = fit(b, maxBytes);
    if (cur.length && byteLength(encode({ type: 'bins', bins: [...cur, one] })) > maxBytes) flush();
    cur.push(one);
  }
  flush();
  return out;
}

function fit(bin: SecondBin, maxBytes: number): SecondBin {
  let b = bin;
  const size = (x: SecondBin) => byteLength(encode({ type: 'bins', bins: [x] }));
  if (size(b) <= maxBytes) return b;
  const top = Object.entries(b.dmgOut).sort((x, y) => y[1] - x[1]);
  for (let keep = Math.min(top.length, 8); keep >= 1 && size(b) > maxBytes; keep--) {
    const rest = top.slice(keep).reduce((a, [, v]) => a + v, 0);
    const d: Record<string, number> = Object.fromEntries(top.slice(0, keep));
    if (rest > 0) d['…'] = rest;
    b = { ...b, dmgOut: d };
  }
  if (size(b) > maxBytes) b = { ...b, ctl: b.ctl.slice(0, 4) };
  return b;
}

/** 服务端去重键。 */
export const binKey = (b: Pick<SecondBin, 'char' | 't' | 'seq'>): string => `${b.char}|${b.t}|${b.seq}`;
