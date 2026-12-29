/** 最近看过的几个星系的实体：放大到头之前就开始取，进去时直接用 */
import { loadSystemBodies, type SystemBodies } from './systemBodies';

const KEEP = 3;

interface Entry {
  /** 已经到了的 */
  last?: SystemBodies;
  listeners: Set<(state: SystemBodies) => void>;
  done: Promise<SystemBodies | undefined>;
}

export class BodyCache {
  private readonly entries = new Map<string, Entry>();

  /** 和 loadSystemBodies 一样；已经取到的马上给。没取全的不留，再调用就是重试 */
  open(
    system: number,
    lang: string,
    onProgress?: (state: SystemBodies) => void,
  ): Promise<SystemBodies | undefined> {
    const key = `${system}:${lang}`;
    const entry = this.entries.get(key) ?? this.load(key, system, lang);
    // 重新放到最后：最久没用的先丢
    this.entries.delete(key);
    this.entries.set(key, entry);
    for (const old of [...this.entries.keys()].slice(0, -KEEP)) this.entries.delete(old);
    if (onProgress) {
      if (entry.last) onProgress(entry.last);
      if (!entry.last || entry.last.loading) entry.listeners.add(onProgress);
    }
    return entry.done;
  }

  private load(key: string, system: number, lang: string): Entry {
    const entry: Entry = { listeners: new Set(), done: Promise.resolve(undefined) };
    const drop = () => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    };
    entry.done = loadSystemBodies(system, lang, (state) => {
      entry.last = state;
      for (const listener of entry.listeners) listener(state);
    }).then(
      (result) => {
        if (!result || result.failed) drop();
        return result;
      },
      (error: unknown) => {
        drop();
        throw error;
      },
    );
    return entry;
  }
}
