/** 地图上模型的文件：几个模型共用的只下载一份，换画质时旧的用到新的到齐为止，没人用了就释放 */

interface Item<T> {
  value: Promise<T>;
  users: number;
  abort: AbortController;
}

/** 几处共用的东西，最后一处不用了就释放；还在下载的取消 */
export class Shelf<T> {
  private readonly items = new Map<string, Item<T>>();

  constructor(private readonly free: (value: T) => void) {}

  /** `drop` 只能调一次 */
  take(
    key: string,
    make: (signal: AbortSignal) => Promise<T>,
  ): { value: Promise<T>; drop: () => void } {
    let item = this.items.get(key);
    if (!item) {
      const abort = new AbortController();
      const made: Item<T> = { value: make(abort.signal), users: 0, abort };
      item = made;
      this.items.set(key, made);
      // 失败的不留，下次重试
      made.value.catch(() => {
        if (this.items.get(key) === made) this.items.delete(key);
      });
    }
    const held = item;
    held.users++;
    return {
      value: held.value,
      drop: () => {
        if (--held.users > 0) return;
        if (this.items.get(key) === held) this.items.delete(key);
        held.abort.abort();
        held.value.then(this.free, () => {});
      },
    };
  }

  get size(): number {
    return this.items.size;
  }
}

/** 一次加载拿到的全部东西，一起释放 */
export class Basket {
  private readonly abort = new AbortController();
  private readonly drops: (() => void)[] = [];

  get signal(): AbortSignal {
    return this.abort.signal;
  }

  take<T>(shelf: Shelf<T>, key: string, make: (signal: AbortSignal) => Promise<T>): Promise<T> {
    this.signal.throwIfAborted();
    const { value, drop } = shelf.take(key, make);
    this.drops.push(drop);
    return value;
  }

  /** 释放时要做的事 */
  own(drop: () => void): void {
    if (this.signal.aborted) drop();
    else this.drops.push(drop);
  }

  drop(): void {
    if (this.signal.aborted) return;
    this.abort.abort();
    for (const drop of this.drops.splice(0)) drop();
  }
}

/** 一个位置：正在用的，和正在下载、要来换掉它的 */
export class Slot<T> {
  /** 正在用的 */
  value?: T;
  /** 正在用的是哪一份 */
  key?: string;
  private basket?: Basket;
  private job?: { key: string; basket: Basket };
  private failed?: string;

  /**
   * @param changed 换上了新的
   * @param failing 没做成；上一份还在用
   */
  constructor(
    private readonly changed: () => void,
    private readonly failing: (key: string, error: unknown) => void,
  ) {}

  /** 要用这一份，返回现在能用的。以最后一次要的为准，先发后到的不生效 */
  want(key: string, load: (basket: Basket) => Promise<T>): T | undefined {
    if (key === this.key) this.cancel();
    else if (key !== this.job?.key && key !== this.failed) this.start(key, load);
    return this.value;
  }

  /** 正在下载 */
  get busy(): boolean {
    return !!this.job;
  }

  /** 没做成的下次再试 */
  retry(): void {
    this.failed = undefined;
  }

  clear(): void {
    this.cancel();
    this.basket?.drop();
    this.value = this.key = this.basket = this.failed = undefined;
  }

  private cancel(): void {
    this.job?.basket.drop();
    this.job = undefined;
  }

  private start(key: string, load: (basket: Basket) => Promise<T>): void {
    this.cancel();
    const job = { key, basket: new Basket() };
    this.job = job;
    load(job.basket).then(
      (value) => {
        if (this.job !== job) return job.basket.drop();
        this.job = this.failed = undefined;
        this.basket?.drop();
        Object.assign(this, { value, key, basket: job.basket });
        this.changed();
      },
      (error: unknown) => {
        job.basket.drop();
        if (this.job !== job) return;
        this.job = undefined;
        this.failed = key;
        this.failing(key, error);
      },
    );
  }
}
