/** 副本地图上的模型：哪些东西画、画多大，交给 SimpleModels 一次画完 */
import type { CrowdItem, ModelQuality, SimpleModels } from '@/modules/items';
import {
  type Camera,
  cameraAxes,
  focalLength,
  lensOf,
  narrowOf,
  scale,
  subtract,
  toCamera,
  type Viewport,
} from '@/shared/orbit/camera';
import { SlowWatch } from '@/shared/quality/quality';
import type { Item, Thing } from '../domain/data';

/** 画面上的半径（像素）到了这么大才画模型，再小是图标；和星系内地图一样 */
export const MODEL_FROM = 20;
/** 会动的隔这么久重画一次 */
const TICK_MS = 33;

/** 在画面里、够大的那些；坐标相对镜头看着的那一点 */
export function crowdOf(
  things: readonly Thing[],
  camera: Camera,
  view: Viewport,
  reachOf: (graphicID: number) => number | undefined,
): CrowdItem[] {
  const project = toCamera(camera);
  const focal = focalLength(view);
  const near = camera.distance * 0.02;
  return things.flatMap((thing) => {
    const { model, id, at } = thing as Item;
    if (!model) return [];
    const extent = reachOf(model.graphicID) ?? model.radius;
    const [x, y, z] = project(at);
    if (!extent || z + extent < near) return [];
    const k = focal / Math.max(z, near);
    const radius = extent * k;
    if (radius < MODEL_FROM) return [];
    // 中心在镜头后面的也可能露出一截，不按画面的边裁
    const out =
      z > near &&
      (Math.abs(x * k) > view.width / 2 + radius * 1.5 ||
        Math.abs(y * k) > view.height / 2 + radius * 1.5);
    if (out) return [];
    return [
      {
        id,
        graphicID: model.graphicID,
        at: subtract(at, camera.target),
        rotation: model.rotation,
        radius,
        extent,
      },
    ];
  });
}

export interface ModelEvents {
  /** 该重画了 */
  onChange: () => void;
  onLoading: (progress: { done: number; total: number } | undefined) => void;
  /** 画得太慢，该换低一档的画质 */
  onSlow: () => void;
}

export class SceneModels {
  /** 画出来的半径，没有画的不在里面 */
  private readonly sizes = new Map<number, number>();
  private readonly models: SimpleModels;
  private slow = new SlowWatch();
  private timer?: ReturnType<typeof setTimeout>;
  private told = '';
  private playing = false;
  private stale = false;

  constructor(
    create: (onChange: () => void, quality: ModelQuality) => SimpleModels,
    quality: ModelQuality,
    private measuring: boolean,
    private readonly events: ModelEvents,
  ) {
    this.models = create(() => {
      this.slow.restart();
      events.onChange();
    }, quality);
  }

  setQuality(quality: ModelQuality, measuring: boolean) {
    this.measuring = measuring;
    this.slow = new SlowWatch();
    this.models.setQuality(quality);
  }

  /** 换了房间：画完新的以后，旧的那些放掉 */
  renew() {
    this.stale = true;
  }

  paint(
    context: CanvasRenderingContext2D,
    camera: Camera,
    view: Viewport,
    things: readonly Thing[],
  ): ReadonlyMap<number, number> {
    clearTimeout(this.timer);
    const from = performance.now();
    const { models, sizes } = this;
    sizes.clear();
    models.begin();
    const crowd = crowdOf(things, camera, view, (id) => models.reachOf(id));
    const { right, up, forward } = cameraAxes(camera);
    const drawn = models.crowd(
      context,
      {
        ...view,
        focal: lensOf(camera, view),
        lens: narrowOf(camera),
        distance: camera.distance,
      },
      { right, up, toward: scale(forward, -1) },
      crowd,
    );
    for (const { id, radius } of crowd) if (drawn.has(id)) sizes.set(id, radius);
    if (this.stale) {
      this.stale = false;
      models.trim();
    }
    this.tell();
    this.plan(from);
    return sizes;
  }

  dispose() {
    clearTimeout(this.timer);
    this.playing = false;
    this.models.dispose();
    this.events.onLoading(undefined);
  }

  private tell() {
    const { progress } = this.models;
    const now = progress ? `${progress.done}/${progress.total}` : '';
    if (now === this.told) return;
    this.told = now;
    this.events.onLoading(progress);
  }

  /** 有会动的就接着画，顺便量一帧要多久：把显卡用的时间也算进去 */
  private plan(from: number) {
    const { moving } = this.models;
    if (moving && !this.playing) this.slow.restart();
    this.playing = moving;
    if (!moving) return;
    this.timer = setTimeout(this.events.onChange, TICK_MS - (performance.now() - from));
    if (!this.measuring) return;
    const watch = this.slow;
    requestAnimationFrame(() => {
      if (watch !== this.slow || !this.playing || document.hidden) return;
      if (!watch.add(performance.now() - from)) return;
      this.measuring = false;
      this.events.onSlow();
    });
  }
}
