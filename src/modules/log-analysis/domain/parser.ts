import { parseBountyBody, parseCombatBody } from './parseLine';
import { HEADER_LABELS } from './vocab';
import type { LogLang, ParsedLog } from './types';

const RECORD_RE = /^\[ (\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2}):(\d{2}) \] \((\w+)\) ?(.*)$/;
const HEADER_RE = /^\s*(.+?)\s*[:：]\s*(.+?)\s*$/;
const SESSION_RE = /(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2}):(\d{2})/;

const utc = (y: string, mo: string, d: string, h: string, mi: string, s: string) =>
  Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);

/** 文件名 `YYYYMMDD_HHMMSS_<角色ID>.txt` 的后缀角色 ID。 */
export function listenerIdFromFileName(fileName?: string): number | undefined {
  const m = fileName && /(?:^|[\\/])\d{8}_\d{6}_(\d+)\.txt$/i.exec(fileName);
  return m ? Number(m[1]) : undefined;
}

const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

/**
 * 流式解析器：按任意切分的文本片段喂入（`feed`），最后 `finish()`。
 * 半行会被缓存到下一次；不以时间戳开头的行视为上一条记录的续行（名字/喊话可能跨行）。
 */
export class LogParser {
  private result: ParsedLog;
  private rest = '';
  private cur: { t: number; type: string; body: string } | null = null;
  private seq = 0;
  private done = false;

  constructor(fileName?: string) {
    this.result = {
      fileName,
      listenerId: listenerIdFromFileName(fileName),
      events: [],
      unknown: new Map(),
      lineTypes: new Map(),
      headerCount: 0,
      anonymous: false,
    };
  }

  feed(chunk: string): void {
    if (this.done) throw new Error('LogParser already finished');
    const text = this.rest + chunk;
    const lines = text.split(/\r\n|\n|\r/);
    // 最后一段可能是半行；以 \r 结尾的片段无法判断是否 \r\n 被切开，一律留到下次
    this.rest = lines.pop() ?? '';
    for (const l of lines) this.line(l);
  }

  /** 实时用：取走并清空已解析出的事件（最后一条记录要等下一条或 `settle` 才会结算）。 */
  drain(): ParsedLog['events'] {
    const out = this.result.events;
    this.result.events = [];
    return out;
  }

  /** 实时用：当前没有更多数据时结算悬着的最后一条记录（少见的续行若随后才到会被当成独立行）。 */
  settle(): void {
    this.flush();
  }

  /** 目前读到的头部信息（听者名等）。 */
  header(): Pick<ParsedLog, 'listenerName' | 'listenerId' | 'sessionStart' | 'lang'> {
    const { listenerName, listenerId, sessionStart, lang } = this.result;
    return { listenerName, listenerId, sessionStart, lang };
  }

  finish(): ParsedLog {
    if (!this.done) {
      if (this.rest) this.line(this.rest);
      this.rest = '';
      this.flush();
      this.done = true;
      const r = this.result;
      r.anonymous = !r.listenerName && r.listenerId === undefined;
    }
    return this.result;
  }

  private line(l: string): void {
    const m = RECORD_RE.exec(l);
    if (m) {
      this.flush();
      this.cur = { t: utc(m[1], m[2], m[3], m[4], m[5], m[6]), type: m[7], body: m[8] };
      return;
    }
    if (this.cur) {
      // 续行；空行（问题弹窗后的空行等）不拼
      if (l.trim()) this.cur.body += `\n${l}`;
      return;
    }
    this.headerLine(l);
  }

  private headerLine(l: string): void {
    const r = this.result;
    const m = HEADER_RE.exec(l);
    if (m) {
      for (const lang of Object.keys(HEADER_LABELS) as LogLang[]) {
        const lab = HEADER_LABELS[lang];
        if (lab.listener.includes(m[1])) {
          r.listenerName = m[2];
          r.lang = lang;
          return;
        }
        if (lab.session.includes(m[1])) {
          const t = SESSION_RE.exec(m[2]);
          if (t) r.sessionStart = utc(t[1], t[2], t[3], t[4], t[5], t[6]);
          r.lang = lang;
          return;
        }
      }
    }
    const title = l.trim();
    for (const lang of Object.keys(HEADER_LABELS) as LogLang[]) {
      if (HEADER_LABELS[lang].title.includes(title)) {
        r.headerCount++;
        r.lang = lang;
      }
    }
  }

  private flush(): void {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    const r = this.result;
    bump(r.lineTypes, c.type);
    if (c.type !== 'combat' && c.type !== 'bounty') return;
    const res = c.type === 'combat' ? parseCombatBody(c.body) : parseBountyBody(c.body);
    if (res.ok) r.events.push({ t: c.t, seq: this.seq++, ...res.event });
    else bump(r.unknown, `${c.type}: ${res.template}`);
  }
}

/** 一次性解析整段文本。 */
export function parseLogText(text: string, fileName?: string): ParsedLog {
  const p = new LogParser(fileName);
  p.feed(text);
  return p.finish();
}

/**
 * 从可读流（`File.stream()` 等）按块解码并解析，避免一次读入整个大文件。
 * 文本按 UTF-8 解码（战斗日志实测为 UTF-8；BOM 由解码器丢弃）。
 */
export async function parseLogStream(
  stream: ReadableStream<Uint8Array>,
  fileName?: string,
  onProgress?: (bytes: number) => void,
): Promise<ParsedLog> {
  const dec = new TextDecoder('utf-8');
  const p = new LogParser(fileName);
  const reader = stream.getReader();
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    p.feed(dec.decode(value, { stream: true }));
    onProgress?.(bytes);
  }
  p.feed(dec.decode());
  return p.finish();
}
