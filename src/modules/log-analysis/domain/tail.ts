import { characterKey } from './merge';
import { LogParser, listenerIdFromFileName } from './parser';
import type { LogEvent } from './types';

/** 一个可增量读取的日志文件（浏览器里由 File System Access 的文件句柄实现）。 */
export interface TailFile {
  name: string;
  size: number;
  /** 毫秒，最后修改时间。 */
  lastModified: number;
  read(start: number, end: number): Promise<Uint8Array>;
}

export interface TailOptions {
  /** 只跟随最近这么久内修改过的文件（毫秒）。 */
  recentMs?: number;
  /** 首次看到文件时最多回读多少字节（取末尾），用来接上正在进行的战斗。 */
  backfillBytes?: number;
}

export interface TailBatch {
  file: string;
  /** 角色键（与离线分析一致）；头部和文件名都读不到时为 undefined。 */
  char?: string;
  name?: string;
  events: LogEvent[];
}

interface FileState {
  offset: number;
  parser: LogParser;
  decoder: TextDecoder;
  name?: string;
}

/** 新事件的来源：浏览器直读目录（LogTailer）或本机小程序（HelperTailer）。 */
export interface EventSource {
  poll(now: number): Promise<TailBatch[]>;
}

/**
 * 跟随日志目录：轮询各文件长度，只读追加的部分，经流式解析器吐出新事件。
 * 处理半行/多字节被切开（解码器流式）、文件被截断（重头读）、新会话文件出现。
 */
export class LogTailer implements EventSource {
  private files = new Map<string, FileState>();
  private readonly recentMs: number;
  private readonly backfill: number;

  constructor(
    private readonly list: () => Promise<TailFile[]>,
    opts: TailOptions = {},
  ) {
    this.recentMs = opts.recentMs ?? 30 * 60 * 1000;
    this.backfill = opts.backfillBytes ?? 2 * 1024 * 1024;
  }

  /** 读一轮；`now` 为本机时间（毫秒）。 */
  async poll(now: number): Promise<TailBatch[]> {
    const out: TailBatch[] = [];
    const listed = (await this.list()).filter((f) => listenerIdFromFileName(f.name) !== undefined || /\.txt$/i.test(f.name));
    for (const f of listed) {
      let st = this.files.get(f.name);
      if (!st) {
        if (now - f.lastModified > this.recentMs) continue;
        st = { offset: Math.max(0, f.size - this.backfill), parser: new LogParser(f.name), decoder: new TextDecoder('utf-8') };
        this.files.set(f.name, st);
      } else if (f.size < st.offset) {
        st.offset = 0;
        st.parser = new LogParser(f.name);
        st.decoder = new TextDecoder('utf-8');
      }
      if (f.size > st.offset) {
        const bytes = await f.read(st.offset, f.size);
        st.offset = f.size;
        const text = st.decoder.decode(bytes, { stream: true });
        st.parser.feed(text);
        // 数据以换行结尾说明最后一条记录已写完，不必等下一条（少见的续行若随后才到会被当成独立行）
        if (/[\r\n]$/.test(text)) st.parser.settle();
      } else {
        st.parser.settle();
      }
      const events = st.parser.drain();
      const h = st.parser.header();
      const char = characterKey(h) ?? characterKey({ listenerId: listenerIdFromFileName(f.name), listenerName: undefined });
      if (events.length || h.listenerName) out.push({ file: f.name, char, name: h.listenerName, events });
    }
    return out;
  }
}
