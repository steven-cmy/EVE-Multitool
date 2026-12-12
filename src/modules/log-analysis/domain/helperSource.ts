import { characterKey } from './merge';
import { LogParser, listenerIdFromFileName } from './parser';
import { connectLoop, newLink, stopLink, type LinkStatus, type WsFactory, type WsLike } from './relayClient';
import type { EventSource, TailBatch } from './tail';

export interface HelperPairing {
  port: number;
  token: string;
}

const STORE_KEY = 'eve-helper-pairing';
const FRAGMENT_RE = /helper=(\d{2,5})\.([0-9a-f]{32})/;

/** 从地址的 `#helper=端口.令牌` 取配对信息（令牌在片段里，不会发给任何服务器）。 */
export const parsePairing = (hash: string): HelperPairing | undefined => {
  const m = FRAGMENT_RE.exec(hash);
  if (!m) return undefined;
  const port = Number(m[1]);
  return port > 0 && port < 65536 ? { port, token: m[2] } : undefined;
};

export function loadPairing(storage: Pick<Storage, 'getItem'> = localStorage): HelperPairing | undefined {
  try {
    const v = JSON.parse(storage.getItem(STORE_KEY) ?? 'null') as HelperPairing | null;
    return v && Number.isInteger(v.port) && /^[0-9a-f]{32}$/.test(v.token) ? v : undefined;
  } catch {
    return undefined;
  }
}
export const savePairing = (p: HelperPairing, storage: Pick<Storage, 'setItem'> = localStorage): void => storage.setItem(STORE_KEY, JSON.stringify(p));
export const forgetPairing = (storage: Pick<Storage, 'removeItem'> = localStorage): void => storage.removeItem(STORE_KEY);

export const helperUrl = (p: HelperPairing): string => `ws://127.0.0.1:${p.port}/ws?token=${p.token}`;

interface FileState {
  parser: LogParser;
  /** 重启后用来丢掉小程序重新回读的旧事件（毫秒）。 */
  floor: number;
  lastT: number;
}

/**
 * 本机小程序作为事件来源：小程序只转发原始行，这里用同一个解析器解析。
 * 断线重连时带上已收到的最大序号，小程序补发其后的行；小程序重启（`session` 变了）时序号归零，
 * 靠事件时间丢掉重复的旧事件。
 */
export class HelperTailer implements EventSource {
  private link = newLink();
  private files = new Map<string, FileState>();
  private lastSeq = 0;
  private session = '';
  private restarted = false;
  statusText: LinkStatus = 'connecting';
  /** 小程序已经丢掉、没能补回的行段数。 */
  gaps = 0;
  version = '';
  error: string | undefined;

  constructor(
    url: string,
    factory: WsFactory,
    private readonly onStatus?: (s: LinkStatus) => void,
  ) {
    connectLoop(this.link, url, factory, {
      onOpen: (ws: WsLike) => ws.send(JSON.stringify({ type: 'resume', after: this.lastSeq })),
      onMessage: (m) => this.handle(m),
      onStatus: (s) => {
        this.statusText = s;
        this.onStatus?.(s);
      },
    });
  }

  private state(file: string): FileState {
    let st = this.files.get(file);
    if (!st) this.files.set(file, (st = { parser: new LogParser(file), floor: 0, lastT: 0 }));
    return st;
  }

  private handle(m: Record<string, unknown>): void {
    if (m.type === 'hello') {
      this.version = String(m.version ?? '');
      const session = String(m.session ?? '');
      if (this.session && session && session !== this.session) {
        this.lastSeq = 0;
        for (const [file, st] of this.files) {
          st.floor = st.lastT;
          st.parser = new LogParser(file);
        }
        this.restarted = true;
      }
      this.session = session || this.session;
    } else if (m.type === 'header' && typeof m.file === 'string') {
      const existing = this.files.get(m.file);
      if (!existing || this.restarted) this.state(m.file).parser.feed(`${(m.lines as string[]).join('\n')}\n`);
    } else if (m.type === 'lines' && typeof m.file === 'string' && typeof m.from === 'number') {
      const lines = m.lines as string[];
      const skip = Math.max(0, this.lastSeq + 1 - m.from);
      const fresh = lines.slice(skip);
      if (fresh.length) {
        this.state(m.file).parser.feed(`${fresh.join('\n')}\n`);
        this.lastSeq = m.from + lines.length - 1;
      }
    } else if (m.type === 'gap') {
      this.gaps++;
    }
  }

  async poll(): Promise<TailBatch[]> {
    const out: TailBatch[] = [];
    for (const [file, st] of this.files) {
      st.parser.settle();
      const events = st.parser.drain().filter((e) => e.t > st.floor);
      for (const e of events) st.lastT = Math.max(st.lastT, e.t);
      const h = st.parser.header();
      const char = characterKey(h) ?? characterKey({ listenerId: listenerIdFromFileName(file), listenerName: undefined });
      if (events.length || h.listenerName) out.push({ file, char, name: h.listenerName, events });
    }
    return out;
  }

  stop(): void {
    stopLink(this.link, {
      onStatus: (s) => {
        this.statusText = s;
        this.onStatus?.(s);
      },
    });
  }
}
