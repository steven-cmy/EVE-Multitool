/**
 * 模型第一次画之前先备好：贴图分几帧传给显卡，着色器在后台编译，备好了一帧只换上一个。
 * 不这样的话，这些事会挤在它第一次出现的那一帧里，画面停住，滚轮和拖动都没反应。
 */
import type { Object3D, PerspectiveCamera, Scene, Texture, WebGLRenderer } from 'three';

/** 每帧最多为没画出来的东西花多久（毫秒） */
const BUDGET_MS = 4;
/** 页面在后台时没有下一帧，隔这么久也往下走 */
const NO_FRAME_MS = 100;
/** 有的显卡驱动一直说没编译好：最多等这么久，剩下的在画的时候编译 */
const PATIENCE_MS = 8000;

const nextFrame = (run: () => void): void => {
  if (typeof requestAnimationFrame !== 'function') return void setTimeout(run);
  let ran = false;
  const once = () => {
    if (!ran) run();
    ran = true;
  };
  requestAnimationFrame(once);
  setTimeout(once, NO_FRAME_MS);
};

/** 排队：一帧里做到用完时间为止，`last` 的做完就等下一帧 */
export class Turns {
  private readonly jobs: { run: () => void; last: boolean }[] = [];
  private waiting = false;

  add(run: () => void, last = false): Promise<void> {
    return new Promise((done, failed) => {
      const job = () => {
        try {
          run();
          done();
        } catch (error) {
          failed(error as Error);
        }
      };
      this.jobs.push({ run: job, last });
      this.wait();
    });
  }

  private wait(): void {
    if (this.waiting) return;
    this.waiting = true;
    nextFrame(this.step);
  }

  private readonly step = () => {
    this.waiting = false;
    const until = performance.now() + BUDGET_MS;
    for (;;) {
      const job = this.jobs.shift();
      job?.run();
      if (!job || job.last || performance.now() >= until) break;
    }
    if (this.jobs.length) this.wait();
  };
}

export class Warmer {
  private readonly turns = new Turns();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: PerspectiveCamera,
  ) {}

  /** 这张贴图传给显卡 */
  upload(texture: Texture, signal: AbortSignal): Promise<void> {
    return this.turns.add(() => {
      signal.throwIfAborted();
      this.renderer.initTexture(texture);
    });
  }

  /** 编译这个东西用的着色器；`within`：平时画在别的地方的，先换过去再回来 */
  async compile(object: Object3D, signal: AbortSignal, within?: (run: () => void) => void) {
    let ready: Promise<unknown> = Promise.resolve();
    const start = () => (ready = this.renderer.compileAsync(object, this.camera, this.scene));
    await this.turns.add(() => {
      signal.throwIfAborted();
      if (within) within(start);
      else start();
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([ready, new Promise((done) => (timer = setTimeout(done, PATIENCE_MS)))]);
    clearTimeout(timer);
    signal.throwIfAborted();
  }

  /** 轮到自己换上：一帧只有一个 */
  turn(signal: AbortSignal): Promise<void> {
    return this.turns.add(() => signal.throwIfAborted(), true);
  }
}
