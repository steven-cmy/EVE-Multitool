/**
 * 3D 预览的下载进度。文件由 source.ts 逐个报告（解码用的 Worker 那边经 decoder.ts 转过来），
 * 界面上每次加载开一个 `Batch`，只算这次开始以后才下载的文件。
 */

/** 一个文件下载到哪里了 */
export interface FileReport {
  /** 同一张贴图可能同时下载大小两种，分开算 */
  id: string;
  /** 资源的完整路径 */
  name: string;
  /** 压缩后多少字节 */
  packed: number;
  state: 'start' | 'going' | 'done' | 'failed';
  /** 下载了几分之几 */
  part: number;
}

export type Report = (file: FileReport) => void;

const listeners = new Set<Report>();
export const report: Report = (file) => {
  for (const listener of listeners) listener(file);
};

export interface Progress {
  /** 正在下载的文件名；一个也没在下载时没有 */
  file?: string;
  /** 这个文件、全部文件下载了几分之几 */
  part: number;
  whole: number;
}

/** 配方只有几 KB，不计入总数；它们下载完才知道要用哪些模型和贴图 */
const isRecipe = (name: string) => name.endsWith('.black');

export class Batch {
  private files = new Map<string, FileReport>();
  private current?: string;
  private expected = 0;
  /** 总大小还在算 */
  private counting = false;
  private turn = 0;

  /** @param size 事先知道一共要下载多少字节的话，总进度按它算 */
  begin(size?: Promise<number>): void {
    const turn = ++this.turn;
    this.files.clear();
    this.current = undefined;
    this.expected = 0;
    this.counting = size !== undefined;
    listeners.add(this.add);
    if (!size) return;
    const settle = (bytes: number) => {
      if (turn !== this.turn) return;
      this.expected = bytes;
      this.counting = false;
    };
    // 算不出来就按已经开始的文件算
    size.then(settle, () => settle(0));
  }

  end(): void {
    this.turn++;
    listeners.delete(this.add);
    this.files.clear();
    this.expected = 0;
  }

  get progress(): Progress {
    const active = (file?: FileReport) => file?.state === 'start' || file?.state === 'going';
    // 一个下载完才换下一个，不来回跳
    if (!active(this.files.get(this.current ?? ''))) {
      this.current = [...this.files.values()].find(active)?.id;
    }
    const file = this.files.get(this.current ?? '');
    let total = 0;
    let loaded = 0;
    for (const { name, packed, part } of this.files.values()) {
      if (isRecipe(name)) continue;
      total += packed;
      loaded += packed * part;
    }
    total = Math.max(total, this.expected);
    return {
      file: file?.name.slice(file.name.lastIndexOf('/') + 1),
      part: file?.part ?? (this.files.size ? 1 : 0),
      whole: this.counting || !total ? 0 : loaded / total,
    };
  }

  private readonly add: Report = (file) => {
    // 上一次加载留下的不算
    if (file.state !== 'start' && !this.files.has(file.id)) return;
    if (file.state === 'failed') this.files.delete(file.id);
    else this.files.set(file.id, file);
  };
}

/**
 * 解压后有多少字节，从文件开头读出来；看不出来时是 undefined。
 * 文件是压缩着传的，浏览器只给解压后的内容，光靠 Content-Length 算不出进度
 */
export function rawSize(head: Uint8Array): number | undefined {
  if (head.byteLength < 148) return undefined;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const word = (at: number) => view.getUint32(at, true);
  if (view.getUint32(0, false) !== 0x44445320) return undefined;
  const [height, width, levels] = [word(12), word(16), Math.max(1, word(28))];
  const code = word(84);
  const text = String.fromCharCode(...head.subarray(84, 88));
  const extended = text === 'DX10';
  const half =
    ['DXT1', 'ATI1', 'BC4U'].includes(text) || (extended && [71, 72, 80].includes(word(128)));
  const cube = word(112) & 0x200 ? 6 : 1;
  const depth = word(112) & 0x200000 ? Math.max(1, word(24)) : 1;
  let bytes = 0;
  for (let level = 0; level < levels; level++) {
    const [w, h, d] = [width, height, depth].map((size) => Math.max(1, size >> level)) as [
      number,
      number,
      number,
    ];
    const layer =
      code === 0
        ? (w * h * word(88)) / 8
        : code === 116
          ? w * h * 16
          : Math.ceil(w / 4) * Math.ceil(h / 4) * (half ? 8 : 16);
    bytes += layer * d;
  }
  return (extended ? 148 : 128) + bytes * cube;
}

/** Granny 模型把整个文件的大小写在文件头里 */
const modelSizeIn = (head: Uint8Array): number | undefined =>
  head.byteLength < 40
    ? undefined
    : new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(36, true);

/** 看不出大小的按压缩到四分之一估 */
const GUESS = 4;
/** 报告得太密没有用 */
const EVERY_MS = 50;

/** 读完一个文件，边读边报告 */
export async function receive(
  response: Response,
  file: Pick<FileReport, 'id' | 'name' | 'packed'>,
  send: Report,
  /** 事先知道一共多少字节 */
  known?: number,
): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const { name, packed } = file;
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  let total = known;
  let last = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!chunks.length) total ??= name.endsWith('.gr2') ? modelSizeIn(value) : rawSize(value);
    chunks.push(value);
    loaded += value.byteLength;
    const now = Date.now();
    if (now - last < EVERY_MS) continue;
    last = now;
    send({ ...file, state: 'going', part: Math.min(0.99, loaded / (total || packed * GUESS)) });
  }
  if (chunks.length === 1) return chunks[0]!;
  const whole = new Uint8Array(loaded);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return whole;
}
