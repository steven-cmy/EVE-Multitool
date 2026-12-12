import { anonymizeBin, type SecondBin } from './bins';
import { LIMITS, PROTOCOL_VERSION, encode, splitBins, type ClientMsg } from './relayProtocol';

/** 浏览器 WebSocket 的最小子集（测试里用假的替换）。 */
export interface WsLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}
export type WsFactory = (url: string) => WsLike;
export type LinkStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** 房间线路的地址：http(s) 后端地址换成 ws(s)。 */
export const roomSocketUrl = (base: string, code: string): string => `${base.replace(/^http/i, 'ws').replace(/\/+$/, '')}/v1/relay/rooms/${code.toUpperCase()}/ws`;

export const newLink = (): Link => ({ ws: undefined, status: 'connecting', attempt: 0, timer: undefined, stopped: false });

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000, 30000];
/** 每次心跳最多补发多少条消息（服务端令牌桶：容量 30、每秒补 2 条）。 */
const MAX_MESSAGES_PER_TICK = 2;

export interface Link {
  ws: WsLike | undefined;
  status: LinkStatus;
  attempt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  stopped: boolean;
}

export function connectLoop(link: Link, url: string, factory: WsFactory, hooks: { onOpen(ws: WsLike): void; onMessage(msg: Record<string, unknown>): void; onStatus(s: LinkStatus): void }): void {
  const open = () => {
    if (link.stopped) return;
    link.status = link.attempt === 0 ? 'connecting' : 'reconnecting';
    hooks.onStatus(link.status);
    const ws = factory(url);
    link.ws = ws;
    ws.onopen = () => {
      link.attempt = 0;
      link.status = 'open';
      hooks.onStatus('open');
      hooks.onOpen(ws);
    };
    ws.onmessage = (e) => {
      try {
        hooks.onMessage(JSON.parse(String(e.data)) as Record<string, unknown>);
      } catch {
        /* 忽略无法解析的消息 */
      }
    };
    const lost = () => {
      if (link.ws !== ws) return;
      link.ws = undefined;
      if (link.stopped) return;
      link.status = 'reconnecting';
      hooks.onStatus('reconnecting');
      link.timer = setTimeout(open, BACKOFF_MS[Math.min(link.attempt++, BACKOFF_MS.length - 1)]);
    };
    ws.onclose = lost;
    ws.onerror = lost;
  };
  open();
}

export function stopLink(link: Link, hooks: { onStatus(s: LinkStatus): void }): void {
  link.stopped = true;
  if (link.timer) clearTimeout(link.timer);
  link.ws?.close();
  link.ws = undefined;
  link.status = 'closed';
  hooks.onStatus('closed');
}

/**
 * 上传端：把每秒桶发给房间。桶先进“未确认”缓冲，收到 `ack` 才删；
 * 断线重连后从未确认的桶开始补发，服务端按 (角色, 秒) 去重，所以重发无害。
 * 缓冲只留最近 `maxUnackedSeconds` 秒，更早的丢弃并上报 `gap`。
 */
export class RelayUplink {
  private link: Link = { ws: undefined, status: 'connecting', attempt: 0, timer: undefined, stopped: false };
  private unacked = new Map<string, SecondBin[]>();
  /** 每个角色已发出但未确认的桶个数（重连后清零，从头重发）。 */
  private sent = new Map<string, number>();
  private names = new Map<string, string>();
  private helloSent = '';
  private gaps: { char: string; fromT: number; toT: number }[] = [];
  statusText: LinkStatus = 'connecting';
  error: string | undefined;
  /** 已确认的桶数（用于界面显示）。 */
  acked = 0;

  constructor(
    private readonly url: string,
    private readonly opts: { factory: WsFactory; client?: string; hideTargets?: () => boolean; onStatus?: (s: LinkStatus) => void; now?: () => number },
  ) {
    connectLoop(this.link, url, opts.factory, {
      onOpen: () => {
        this.sent.clear();
        this.helloSent = '';
        this.flush();
      },
      onMessage: (m) => this.handle(m),
      onStatus: (s) => {
        this.statusText = s;
        opts.onStatus?.(s);
      },
    });
  }

  setChars(names: Map<string, string | undefined>): void {
    for (const [c, n] of names) this.names.set(c, n ?? c);
  }

  push(bins: SecondBin[]): void {
    const hide = this.opts.hideTargets?.() ?? false;
    for (const raw of bins) {
      const b = hide ? anonymizeBin(raw) : raw;
      let list = this.unacked.get(b.char);
      if (!list) this.unacked.set(b.char, (list = []));
      list.push(b);
      const minT = b.t - LIMITS.maxUnackedSeconds;
      let drop = 0;
      while (drop < list.length && list[drop].t < minT) drop++;
      if (drop > 0) {
        this.gaps.push({ char: b.char, fromT: list[0].t, toT: list[drop - 1].t });
        list.splice(0, drop);
        this.sent.set(b.char, Math.max(0, (this.sent.get(b.char) ?? 0) - drop));
      }
    }
  }

  /** 每秒调用一次：发 hello（有新角色时）和尚未发出的桶。 */
  tick(): void {
    this.flush();
  }

  private flush(): void {
    const ws = this.link.ws;
    if (!ws || this.link.status !== 'open') return;
    const chars = [...this.unacked.keys()].sort();
    const sig = chars.map((c) => `${c}=${this.names.get(c) ?? ''}`).join('|');
    if (chars.length && sig !== this.helloSent) {
      ws.send(encode({ type: 'hello', v: PROTOCOL_VERSION, client: this.opts.client ?? 'web', chars: chars.map((c) => ({ char: c, name: this.names.get(c) })) } as ClientMsg & { type: 'hello' }));
      this.helloSent = sig;
    }
    for (const g of this.gaps.splice(0)) ws.send(encode({ type: 'gap', ...g }));
    const pending: SecondBin[] = [];
    for (const [c, list] of this.unacked) {
      const from = this.sent.get(c) ?? 0;
      pending.push(...list.slice(from));
    }
    if (pending.length === 0) return;
    pending.sort((a, b) => a.t - b.t);
    const msgs = splitBins(pending);
    let sentBins = 0;
    for (const m of msgs.slice(0, MAX_MESSAGES_PER_TICK)) {
      ws.send(m);
      sentBins += (JSON.parse(m) as { bins: SecondBin[] }).bins.length;
    }
    // 按已发出的桶数推进各角色的指针（pending 是时间序，按桶的角色逐个计）
    for (const b of pending.slice(0, sentBins)) this.sent.set(b.char, (this.sent.get(b.char) ?? 0) + 1);
  }

  private handle(m: Record<string, unknown>): void {
    if (m.type === 'ack' && typeof m.char === 'string' && typeof m.upTo === 'number') {
      const list = this.unacked.get(m.char);
      if (!list) return;
      const keep = list.filter((b) => b.seq > (m.upTo as number));
      const removed = list.length - keep.length;
      this.acked += removed;
      this.unacked.set(m.char, keep);
      this.sent.set(m.char, Math.max(0, (this.sent.get(m.char) ?? 0) - removed));
    } else if (m.type === 'error') {
      this.error = String(m.code ?? 'error');
      if (['full', 'banned', 'version', 'closed'].includes(this.error)) this.stop();
    }
  }

  /** 尚未被服务端确认的桶数（含未发出的）。 */
  get backlog(): number {
    let n = 0;
    for (const l of this.unacked.values()) n += l.length;
    return n;
  }

  stop(): void {
    stopLink(this.link, { onStatus: (s) => { this.statusText = s; this.opts.onStatus?.(s); } });
  }
}

export interface MemberRow {
  char: string;
  name: string;
  dps: [number, number, number];
  hps30: number;
  taken10: number;
  dmgOut: number;
  repOut: number;
  /** 最近 30 秒电容速率（GJ/s）：毁电、吸电、传电给出、被毁电、被吸电、收到传电；旧服务器没有。 */
  cap?: number[];
  idle: number;
}
export interface RoomTarget { key: string; damage: number }
export interface RoomDry { char: string; type: 'neut' | 'nos'; other: string; per: number; full: number; cycles: number; start: number; end: number }
export interface RoomEnergy { key: string; neut: number; nos: number }
export interface RoomCtl { char: string; dir: 'in' | 'out'; type: string; other: string; start: number; end: number; count: number }
export interface RoomState {
  t: number;
  count: number;
  teamDps: [number, number, number];
  teamHps30: number;
  teamCap: number[];
  focus: number;
  members: Map<string, MemberRow>;
  targets: RoomTarget[];
  ctl: RoomCtl[];
  dry: RoomDry[];
  energy: RoomEnergy[];
}

export const emptyRoom = (): RoomState => ({ t: 0, count: 0, teamDps: [0, 0, 0], teamHps30: 0, teamCap: [0, 0, 0, 0, 0, 0], focus: 0, members: new Map(), targets: [], ctl: [], dry: [], energy: [] });

/** 把一条服务端快照（全量或增量）并进当前状态。 */
export function applySnapshot(state: RoomState, snap: Record<string, unknown>): RoomState {
  const next: RoomState = { ...state, members: new Map(state.members) };
  if (snap.full) next.members.clear();
  for (const r of (snap.members as MemberRow[] | undefined) ?? []) next.members.set(r.char, r);
  for (const c of (snap.removed as string[] | undefined) ?? []) next.members.delete(c);
  next.t = Number(snap.t ?? state.t);
  next.count = Number(snap.count ?? next.members.size);
  next.teamDps = (snap.teamDps as [number, number, number]) ?? state.teamDps;
  next.teamHps30 = Number(snap.teamHps30 ?? state.teamHps30);
  next.focus = Number(snap.focus ?? state.focus);
  if (Array.isArray(snap.teamCap)) next.teamCap = snap.teamCap as number[];
  if (Array.isArray(snap.dry)) next.dry = snap.dry as RoomDry[];
  if (Array.isArray(snap.energy)) next.energy = snap.energy as RoomEnergy[];
  if (Array.isArray(snap.targets)) next.targets = snap.targets as RoomTarget[];
  if (Array.isArray(snap.ctl)) next.ctl = snap.ctl as RoomCtl[];
  return next;
}

/** 观看端：订阅房间的汇总快照，断线自动重连并重新订阅。 */
export class RelayViewer {
  private link: Link = { ws: undefined, status: 'connecting', attempt: 0, timer: undefined, stopped: false };
  state: RoomState = emptyRoom();
  statusText: LinkStatus = 'connecting';
  error: string | undefined;

  constructor(
    url: string,
    private readonly opts: { factory: WsFactory; every?: number; detail?: 'members' | 'team'; onUpdate?: (s: RoomState) => void; onStatus?: (s: LinkStatus) => void },
  ) {
    connectLoop(this.link, url, opts.factory, {
      onOpen: (ws) => ws.send(encode({ type: 'sub', every: opts.every ?? 1, detail: opts.detail ?? 'members' } as unknown as ClientMsg)),
      onMessage: (m) => {
        if (m.type === 'snap') {
          this.state = applySnapshot(this.state, m);
          opts.onUpdate?.(this.state);
        } else if (m.type === 'error') {
          this.error = String(m.code ?? 'error');
          this.stop();
        }
      },
      onStatus: (s) => {
        this.statusText = s;
        opts.onStatus?.(s);
      },
    });
  }

  stop(): void {
    stopLink(this.link, { onStatus: (s) => { this.statusText = s; this.opts.onStatus?.(s); } });
  }
}
