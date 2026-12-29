/**
 * 星系内地图渲染（Canvas 2D）。一个星系最多一两百个实体，难点不在数量而在尺度：
 * 同一张图要从整个星系（几十亿公里）放大到一颗卫星旁的空间站，所以投影全程用双精度自己算，
 * 图标和文字直接画在画布上。只在画面有变化时画一帧。
 */
import { aroundPointer, setDrawnText, type DrawnText } from '@/shared/names/nameAtPoint';
import type { MapMode } from '@/shared/route/types';
import { BODY_ORDER, ICON_SIZE, moonGaps, stackBodies } from '../domain/bodyGroups';
import {
  add,
  cameraAxes,
  clipNear,
  compassTurn,
  distance,
  dot,
  focalLength,
  length,
  mayCross,
  orbitPath,
  scale,
  subtract,
  toCamera,
  toScreen,
  type Camera,
  type Vec3,
} from '../domain/orbit';
import { BLACK_HOLE, effectColor, starColor } from '../domain/stars';
import type { BodyKind, SystemBody } from '../domain/systemBodies';
import { loadSimpleModels, type SimpleModels, type SimplePart } from '@/modules/items';
import { beltRocks } from '../domain/beltRocks';
import { BODY_ICONS } from './bodyIcons';
import { KEY_PAN, KEY_TURN, mapKey } from '@/shared/orbit/keys';
import { attachMapPointer, DRAG_THRESHOLD } from '@/shared/orbit/pointer';
import { canvasFont, whenMapFontsReady } from './mapFont';
import { MapZoom } from './mapZoom';

/** 图上叠在一起的几个实体；坐标相对画布左上角 */
export interface Stack {
  /** 按重要程度排，第一个是画出来的 */
  bodies: SystemBody[];
  x: number;
  y: number;
  /** 画布的大小 */
  width: number;
  height: number;
}

export interface SystemMapEvents {
  /** 点在空白处时没有 id */
  onPick: (id: number | undefined) => void;
  /** 右键单击或长按；点在空白处时没有 id。`page` 是窗口坐标 */
  onMenu: (id: number | undefined, page: { x: number; y: number }) => void;
  /**
   * 指针停在（触屏是点按）叠在一起的几个实体上；移开时没有 stack。
   * `now`：视角变了，马上收起
   */
  onStack?: (stack: Stack | undefined, now?: boolean) => void;
  /** 画布上有按下动作 */
  onPress?: () => void;
  /** 视角绕竖轴转了多少度；0 是北朝上 */
  onTurn?: (degrees: number) => void;
  /** 缩小到头后还在继续缩小：0 到 1，1 是该出去了；离开这一头时是 undefined */
  onEdge?: (share: number | undefined) => void;
}

type Angle = Pick<Camera, 'yaw' | 'pitch'>;

interface Drawn {
  body: SystemBody;
  x: number;
  y: number;
  /** 图标或球体的半径（像素） */
  size: number;
  depth: number;
  /** 叠在这一处的全部实体，第一个是自己 */
  members: SystemBody[];
  /** 其中排在最后的几颗卫星不画图标 */
  folded: number;
}

/** 和星图一样 */
const BACKGROUND = '#0b0f16';
const PICK_RADIUS = 12;
const MOON_ORBIT_MIN = 14;
/** 最近能靠到多近：星门只有几公里大 */
const MIN_DISTANCE = 1e4;
/** 半径超过这么多像素就不画图标，画成球 */
const BODY_FROM = 7;
/** 空间站和星门、小行星带换成模型的大小：再小就看不清，图标更好认 */
const MODEL_FROM = 12;
const BELT_FROM = 40;
const DEFAULT_PITCH = 0.75;
const FLY_MS = 450;
/** 过渡开始时整个星系缩成星图上圆的大小（半径，像素），画在比它大一点的圆里 */
const SEED = 12;
const SEED_CLIP = 15;

/** 还不知道是哪种恒星 */
const UNKNOWN_STAR: Drawn = {
  body: { id: 0, kind: 'star', name: '', typeID: 0, typeName: '', position: [0, 0, 0] },
  x: 0,
  y: 0,
  size: 0,
  depth: 1,
  members: [],
  folded: 0,
};

export class SystemMap {
  private canvas = document.createElement('canvas');
  private context = this.canvas.getContext('2d')!;
  private icons = new Map<BodyKind, HTMLImageElement>();
  private camera: Camera = { target: [0, 0, 0], yaw: 0, pitch: DEFAULT_PITCH, distance: 1e13 };
  /** 2d：从正上方看，北朝上，不能旋转 */
  private mode: MapMode = '3d';
  private view = { width: 1, height: 1 };
  private bodies: SystemBody[] = [];
  private byID = new Map<number, SystemBody>();
  private orbits = new Map<number, Vec3[]>();
  /** 行星 → 它的卫星一般隔多远 */
  private gaps = new Map<number, number>();
  private drawn: Drawn[] = [];
  private hidden: ReadonlySet<BodyKind> = new Set();
  private labels = true;
  private selected?: number;
  private hovered?: number;
  /** 画面上写出来的名称和位置 */
  private written: { id: number; text: string; box: readonly [number, number, number, number] }[] =
    [];
  private reference?: number;
  private measured = '';
  private frame = 0;
  /** 低精度模型；第一次要画或选中一个实体的时候才加载 */
  private models?: SimpleModels;
  private modelsAsked = false;
  /** 第几次加载模型：暂停以后才到的不要了 */
  private asking = 0;
  private rocks = new Map<number, SimplePart[]>();
  private flight?: { from: Camera; to: Camera; start: number; ms?: number };
  /** 正在进出：e 从 0（星图）到 1（星系里面）；out 是出去时原来的相机 */
  private cross?: { e: number; angle: Angle; out?: Camera };
  private paused = false;
  /** 实体还没到：先画出恒星 */
  private waiting = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private touch = false;
  /** 用户动过视角之后，数据陆续到达时不再自动移动 */
  touched = false;
  /** 焦点锁在某个实体上：双指也朝它缩放，直到平移或回到整个星系 */
  private locked = false;
  private motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  private readonly zooming = new MapZoom({
    room: () => ({
      nearer: Math.log(this.camera.distance / MIN_DISTANCE),
      farther: Math.log(this.farthest() / this.camera.distance),
    }),
    apply: (amount) => this.scaleDistance(Math.exp(-amount)),
    wake: () => this.requestDraw(),
    still: () => !!this.motion?.matches,
    edge: { side: 'farther', on: (share) => this.events.onEdge?.(share) },
  });
  private pinchBegins = false;
  private detach!: () => void;
  private observer: ResizeObserver;

  private disposed = false;

  constructor(
    private container: HTMLElement,
    private events: SystemMapEvents,
    private colorOf: (body: SystemBody) => string,
  ) {
    const canvas = this.canvas;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    container.prepend(canvas);
    setDrawnText(canvas, this.textAt);
    void whenMapFontsReady(() => {
      if (!this.disposed) this.requestDraw();
    });
    for (const [kind, url] of Object.entries(BODY_ICONS)) {
      const image = new Image();
      image.onload = () => this.requestDraw();
      image.src = url;
      this.icons.set(kind as BodyKind, image);
    }
    canvas.addEventListener('pointerdown', this.pointerDown);
    canvas.addEventListener('pointermove', this.pointerMove);
    canvas.addEventListener('pointerup', this.pointerUp);
    canvas.addEventListener('pointercancel', this.pointerUp);
    canvas.addEventListener('pointerleave', this.pointerLeave);
    this.attach();
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    container.addEventListener('keydown', this.keyDown);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  private attach() {
    this.detach = attachMapPointer(this.canvas, {
      press: () => this.events.onPress?.(),
      click: (x, y) => {
        const item = this.pick(x, y);
        if (!item) return this.events.onPick(undefined);
        // 手指没法悬停：点按展开，再点其中一行
        if (this.touch && item.members.length > 1) this.openStack(item);
        else this.events.onPick(item.body.id);
      },
      doubleClick: (x, y) => {
        const id = this.pick(x, y)?.body.id;
        if (!id) return;
        if (this.mode === '2d') this.focus(id);
        else this.center(id);
      },
      menu: (x, y, page) => this.events.onMenu(this.pick(x, y)?.body.id, page),
    });
  }

  // ---------- 数据 ----------

  /** 换数据，视角不变；`waiting`：还在取，先只画恒星 */
  setBodies(bodies: SystemBody[], waiting = false) {
    this.bodies = bodies;
    this.waiting = waiting && !bodies.length;
    this.byID = new Map(bodies.map((body) => [body.id, body]));
    this.orbits.clear();
    this.gaps = moonGaps(bodies);
    for (const body of bodies) {
      const center =
        body.kind === 'planet'
          ? ([0, 0, 0] as const)
          : body.kind === 'moon'
            ? this.byID.get(body.parentID ?? 0)?.position
            : undefined;
      if (center) this.orbits.set(body.id, orbitPath(center, body.position));
    }
    this.preload();
    this.requestDraw();
  }

  setSelected(id: number | undefined, reference: number | undefined, measured: string) {
    if (id !== this.selected) {
      this.selected = id;
      this.preload();
    }
    this.reference = reference;
    this.measured = measured;
    this.requestDraw();
  }

  setHidden(kinds: ReadonlySet<BodyKind>, labels: boolean) {
    this.hidden = kinds;
    this.labels = labels;
    this.requestDraw();
  }

  // ---------- 相机 ----------

  private extent(): number {
    return Math.max(1e10, ...this.bodies.map((body) => length(body.position)));
  }

  /** 整个星系放进画面需要的距离 */
  private fitDistance(): number {
    const { width, height } = this.view;
    const half = Math.min(width, height) / 2;
    return (this.extent() * focalLength(this.view)) / (half * 0.88);
  }

  /** 刚打开时的远近：整个星系，四周留出星门连线的地方 */
  private openDistance(): number {
    return this.fitDistance() * 1.2;
  }

  /** 最远拉到多远 */
  private farthest(): number {
    return this.fitDistance() * 2;
  }

  /** 整个星系缩成一个圆点那么大的距离 */
  private farDistance(): number {
    const { width, height } = this.view;
    return (this.fitDistance() * 0.88 * Math.min(width, height)) / 2 / SEED;
  }

  private get level(): Angle {
    return { yaw: 0, pitch: this.mode === '2d' ? Math.PI / 2 : DEFAULT_PITCH };
  }

  /** 换 2D、3D：焦点和远近不变 */
  setMode(mode: MapMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.land();
    this.flyTo({ ...this.camera, ...this.level });
  }

  /** 回到刚打开时的取景：整个星系 */
  reset() {
    this.locked = false;
    this.flyTo({ target: [0, 0, 0], ...this.level, distance: this.openDistance() });
  }

  // ---------- 进出星系 ----------

  /** 从哪个方向看；星图回来时用同一个方向 */
  get angle(): Angle {
    const { yaw, pitch } = this.flight?.to ?? this.camera;
    return { yaw, pitch };
  }

  /** 开始进去。`angle`：星图 3D 现在的方向 */
  enter(angle: Angle = this.level) {
    this.beginCross({ e: 0, angle: this.mode === '2d' ? this.level : angle });
  }

  /** 开始出去 */
  exit() {
    this.land();
    this.beginCross({ e: 1, angle: this.angle, out: this.camera });
  }

  private beginCross(cross: NonNullable<SystemMap['cross']>) {
    this.closeStack();
    this.land();
    this.locked = false;
    this.hovered = undefined;
    this.cross = cross;
    this.drawCross(cross.e);
  }

  /** 过渡中的一帧 */
  drawCross(e: number) {
    if (!this.cross) return;
    this.cross.e = e;
    this.draw();
  }

  private crossCamera({ e, angle, out }: NonNullable<SystemMap['cross']>): Camera {
    const far = this.farDistance();
    if (!out) {
      return { target: [0, 0, 0], ...angle, distance: far * (this.openDistance() / far) ** e };
    }
    const away = far * (out.distance / far) ** e;
    // 焦点跟着距离走，免得中途飞出画面
    const left = (far - away) / (far - out.distance || 1);
    return { target: scale(out.target, left), ...angle, distance: away };
  }

  /** 过渡完了，或者中途跳到结尾 */
  endCross() {
    const { cross } = this;
    if (!cross) return;
    this.cross = undefined;
    this.camera = this.crossCamera({ ...cross, e: 1 });
    this.canvas.style.opacity = '';
    // 过渡中换了 2D
    if (this.mode === '2d' && this.camera.pitch !== this.level.pitch) {
      this.camera = { ...this.camera, ...this.level };
    }
    this.requestDraw();
  }

  /** 从远处靠近到刚打开时的远近；`from` 是那时距离的几倍，不给时从最小的样子开始 */
  approach(ms: number, from?: number) {
    this.land();
    this.locked = false;
    const angle = this.mode === '2d' ? this.level : this.angle;
    const to: Camera = { target: [0, 0, 0], ...angle, distance: this.openDistance() };
    const start = { ...to, distance: from ? to.distance * from : this.farDistance() };
    this.camera = this.motion?.matches ? to : start;
    if (!this.motion?.matches) this.flight = { from: start, to, start: performance.now(), ms };
    this.requestDraw();
  }

  /** 不再重画，放掉画布和模型占的显存 */
  pause() {
    this.endCross();
    this.paused = true;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.land();
    this.pointers.clear();
    this.canvas.width = this.canvas.height = 1;
    this.models?.dispose();
    this.models = undefined;
    this.modelsAsked = false;
    this.asking++;
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.hovered = undefined;
    // 切走时还按着的手指不会再收到松开
    this.detach();
    this.attach();
    this.zooming.release();
    this.land();
    this.preload();
    this.resize();
  }

  /** 转回北朝上，俯仰和远近不变 */
  faceNorth() {
    this.flyTo({ ...this.camera, yaw: 0 });
  }

  /** 把焦点移到某个实体上，远近不变 */
  center(id: number) {
    const body = this.byID.get(id);
    if (!body) return;
    this.locked = true;
    this.flyTo({ ...this.camera, target: body.position });
  }

  /**
   * 移到某个实体旁边；行星连同它的卫星一起放进画面。`level`：视角恢复成刚打开时的角度；
   * `close`：除了恒星和行星，都靠近到看得出外形，否则留着周围；`model`：恒星和行星也靠近
   */
  focus(id: number, { level = false, close = false, model = false } = {}) {
    const body = this.byID.get(id);
    if (!body) return;
    this.locked = true;
    const angle = level ? this.level : {};
    const radius = body.model?.radius ?? body.radius;
    if (radius && (model || (close && body.kind !== 'star' && body.kind !== 'planet'))) {
      this.flyTo({ ...this.camera, ...angle, target: body.position, distance: radius * 11 });
      return;
    }
    if (body.kind === 'star' || body.kind === 'effect') {
      this.flyTo({
        ...this.camera,
        ...angle,
        target: body.position,
        distance: this.openDistance(),
      });
      return;
    }
    const reach = this.bodies
      .filter((other) => other.parentID === id)
      .map((other) => distance(other.position, body.position));
    const size = Math.max(...reach, (body.radius ?? 0) * 4, body.kind === 'gate' ? 1e9 : 2e7);
    this.flyTo({ ...this.camera, ...angle, target: body.position, distance: size * 3.6 });
  }

  /** 移动途中又有操作：直接到位，焦点才不会停在半路 */
  private land() {
    this.zooming.stop();
    this.finishFlight();
  }

  private finishFlight() {
    if (this.flight) this.camera = this.flight.to;
    this.flight = undefined;
  }

  /** 朝焦点缩放 */
  private scaleDistance(factor: number) {
    this.closeStack();
    this.camera = { ...this.camera, distance: this.limit(this.camera.distance * factor) };
    this.requestDraw();
  }

  private limit(value: number): number {
    return Math.min(Math.max(value, MIN_DISTANCE), this.farthest());
  }

  private flyTo(to: Camera) {
    // 进出途中不接受别的移动
    if (this.cross) return;
    this.closeStack();
    this.zooming.stop();
    this.zooming.release();
    if (this.motion?.matches || !this.drawn.length) {
      this.flight = undefined;
      this.camera = to;
    } else {
      // 从近的那一边转过去
      const turn = this.camera.yaw - to.yaw;
      const yaw = to.yaw + Math.atan2(Math.sin(turn), Math.cos(turn));
      this.flight = { from: { ...this.camera, yaw }, to, start: performance.now() };
    }
    this.requestDraw();
  }

  private stepFlight() {
    const flight = this.flight;
    if (!flight) return;
    const t = Math.min(1, (performance.now() - flight.start) / (flight.ms ?? FLY_MS));
    const k = t * t * (3 - 2 * t);
    const { from, to } = flight;
    // 距离跨好几个数量级，按对数插值；目标点跟着距离走，免得中途飞出画面
    const zoom = from.distance * (to.distance / from.distance) ** k;
    const ratio = from.distance - to.distance;
    const shift = Math.abs(ratio) > 1e-6 * to.distance ? (from.distance - zoom) / ratio : k;
    this.camera = {
      target: add(from.target, scale(subtract(to.target, from.target), shift)),
      yaw: from.yaw + (to.yaw - from.yaw) * k,
      pitch: from.pitch + (to.pitch - from.pitch) * k,
      distance: zoom,
    };
    if (t >= 1) {
      this.flight = undefined;
      this.camera = to;
    }
    this.requestDraw();
  }

  private rotate(dx: number, dy: number) {
    this.camera = {
      ...this.camera,
      yaw: (this.camera.yaw - dx * 0.006) % (Math.PI * 2),
      pitch: Math.min(Math.PI / 2, Math.max(-Math.PI / 2, this.camera.pitch + dy * 0.006)),
    };
  }

  /** 目标点深度上，画面偏移对应的星系坐标 */
  private planeOffset(dx: number, dy: number): Vec3 {
    const { right, up } = cameraAxes(this.camera);
    const k = this.camera.distance / focalLength(this.view);
    return add(scale(right, dx * k), scale(up, -dy * k));
  }

  /** 在焦点所在、平行于画面的平面上平移 */
  private pan(dx: number, dy: number) {
    if (this.moved > DRAG_THRESHOLD) this.locked = false;
    this.camera = {
      ...this.camera,
      target: subtract(this.camera.target, this.planeOffset(dx, dy)),
    };
  }

  /** 双指缩放：以两指中间为中心，那里有实体时朝实体的真实位置靠近。焦点锁定时朝焦点缩放 */
  private zoomAt(x: number, y: number, factor: number) {
    if (this.locked) return this.scaleDistance(factor);
    this.closeStack();
    this.land();
    const next = this.limit(this.camera.distance * factor);
    const f = next / this.camera.distance;
    const under = this.pick(x, y)?.body;
    const toward = under
      ? subtract(under.position, this.camera.target)
      : this.planeOffset(x - this.view.width / 2, y - this.view.height / 2);
    this.camera = {
      ...this.camera,
      target: add(this.camera.target, scale(toward, 1 - f)),
      distance: next,
    };
    this.requestDraw();
  }

  // ---------- 操作 ----------

  private local(event: MouseEvent) {
    const box = this.canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private openStack({ members, x, y }: Drawn) {
    this.events.onStack?.({ bodies: members, x, y, ...this.view });
  }

  private closeStack() {
    this.events.onStack?.(undefined, true);
  }

  private pick(x: number, y: number): Drawn | undefined {
    let best: Drawn | undefined;
    let least = Infinity;
    for (const item of this.drawn) {
      const gap = Math.hypot(item.x - x, item.y - y);
      if (gap > Math.max(PICK_RADIUS, item.size)) continue;
      // 画得很大的球体只在旁边没有图标时才算点中
      const score = gap + (item.size > PICK_RADIUS ? PICK_RADIUS : 0);
      if (score < least) {
        least = score;
        best = item;
      }
    }
    return best;
  }

  private pointerDown = (event: PointerEvent) => {
    this.canvas.setPointerCapture(event.pointerId);
    this.touch = event.pointerType === 'touch';
    this.closeStack();
    if (!this.pointers.size) this.moved = 0;
    this.touched = true;
    this.pointers.set(event.pointerId, this.local(event));
    this.pinchBegins = this.pointers.size === 2;
    this.land();
    this.zooming.release();
  };

  private pointerMove = (event: PointerEvent) => {
    const now = this.local(event);
    const before = this.pointers.get(event.pointerId);
    if (!before) {
      const item = this.pick(now.x, now.y);
      const id = item?.body.id;
      if (item && item.members.length > 1) this.openStack(item);
      else this.events.onStack?.(undefined);
      if (id !== this.hovered) {
        this.hovered = id;
        this.canvas.style.cursor = id ? 'pointer' : 'grab';
        this.requestDraw();
      }
      return;
    }
    const [dx, dy] = [now.x - before.x, now.y - before.y];
    this.moved += Math.hypot(dx, dy);
    const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
    this.pointers.set(event.pointerId, now);
    if (other) {
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(now.x - other.x, now.y - other.y);
      this.pan(dx / 2, dy / 2);
      if (was > 0 && is > 0) {
        this.zooming.pinch(Math.log(is / was), this.pinchBegins);
        this.pinchBegins = false;
        this.zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, was / is);
      }
    } else if (this.mode === '2d' || event.buttons & 6 || event.shiftKey) {
      this.pan(dx, dy);
    } else {
      this.rotate(dx, dy);
    }
    this.requestDraw();
  };

  private pointerUp = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
  };

  private pointerLeave = (event: PointerEvent) => {
    this.hovered = undefined;
    // 手指抬起也算离开，点按展开的列表要留着
    if (event.pointerType !== 'touch') this.events.onStack?.(undefined);
    this.requestDraw();
  };

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    this.touched = true;
    this.finishFlight();
    this.zooming.wheel(event);
  };

  private keyDown = (event: KeyboardEvent) => {
    const key = mapKey(event);
    if (!key) return;
    event.preventDefault();
    this.touched = true;
    this.closeStack();
    this.finishFlight();
    if ('zoom' in key) return this.zooming.key(key.zoom, event.repeat);
    this.zooming.stop();
    this.zooming.release();
    if (this.mode === '3d') this.rotate(key.move[0] * KEY_TURN, key.move[1] * KEY_TURN);
    else {
      this.locked = false;
      const { target } = this.camera;
      const shift = this.planeOffset(key.move[0] * KEY_PAN, key.move[1] * KEY_PAN);
      this.camera = { ...this.camera, target: add(target, shift) };
    }
    this.requestDraw();
  };

  // ---------- 绘制 ----------

  private resize() {
    if (this.paused) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const before = this.view;
    this.view = {
      width: Math.max(1, this.container.clientWidth),
      height: Math.max(1, this.container.clientHeight),
    };
    this.canvas.width = Math.round(this.view.width * ratio);
    this.canvas.height = Math.round(this.view.height * ratio);
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (before.width <= 1) this.camera = { ...this.camera, distance: this.openDistance() };
    this.requestDraw();
  }

  requestDraw() {
    if (this.frame || this.paused || this.cross) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.stepFlight();
      this.zooming.step();
      this.zooming.check();
      this.draw();
    });
  }

  private path(points: Vec3[], project: (p: Vec3) => Vec3) {
    const near = this.camera.distance * 1e-4;
    const c = this.context;
    c.beginPath();
    let previous: Vec3 | undefined;
    let pen = false;
    for (const point of points) {
      const next = project(point);
      const part = previous && clipNear(previous, next, near);
      previous = next;
      if (!part) {
        pen = false;
        continue;
      }
      const a = toScreen(part[0], this.view);
      const b = toScreen(part[1], this.view);
      if (!mayCross(a, b, this.view)) {
        pen = false;
        continue;
      }
      if (!pen) c.moveTo(...a);
      c.lineTo(...b);
      pen = true;
    }
    c.stroke();
  }

  private draw() {
    const c = this.context;
    const { width, height } = this.view;
    const { cross } = this;
    if (cross) {
      this.camera = this.crossCamera(cross);
      this.canvas.style.opacity = String(Math.min(1, cross.e / 0.1));
      c.clearRect(0, 0, width, height);
      c.save();
      c.beginPath();
      const full = Math.hypot(width, height) / 2;
      c.arc(width / 2, height / 2, SEED_CLIP * (full / SEED_CLIP) ** cross.e, 0, Math.PI * 2);
      c.clip();
    }
    c.fillStyle = BACKGROUND;
    c.fillRect(0, 0, width, height);
    const project = toCamera(this.camera);
    const focal = focalLength(this.view);
    const near = this.camera.distance * 1e-4;

    const placed = new Map<number, Drawn>();
    for (const body of this.bodies) {
      const p = project(body.position);
      // 镜头已经进到球里面的不画
      if (p[2] < near || length(p) < (body.radius ?? 0)) continue;
      const [x, y] = toScreen(p, this.view);
      const actual = ((body.model?.radius ?? body.radius ?? 0) * focal) / p[2];
      placed.set(body.id, { body, x, y, size: actual, depth: p[2], members: [body], folded: 0 });
    }
    /** 拉远以后图标会互相盖住的卫星：收进行星里。行星没画出来时照常 */
    const folded = ({ id, kind, parentID }: SystemBody): boolean => {
      if (kind !== 'moon' || id === this.selected || id === this.reference) return false;
      const planet = placed.get(parentID ?? 0);
      if (!planet || this.hidden.has('planet')) return false;
      return ((this.gaps.get(planet.body.id) ?? 0) * focal) / planet.depth < ICON_SIZE;
    };

    c.lineWidth = 1;
    for (const [id, points] of this.orbits) {
      const body = this.byID.get(id)!;
      if (this.hidden.has(body.kind)) continue;
      if (body.kind === 'moon') {
        const planet = placed.get(body.parentID ?? 0);
        const size = distance(body.position, this.byID.get(body.parentID ?? 0)!.position);
        if (!planet || (size * focal) / planet.depth < MOON_ORBIT_MIN) continue;
        if (folded(body)) continue;
      }
      const active = id === this.selected || id === this.hovered;
      c.strokeStyle = active
        ? 'rgba(150, 205, 255, 0.85)'
        : body.kind === 'planet'
          ? 'rgba(150, 165, 190, 0.38)'
          : 'rgba(150, 165, 190, 0.22)';
      this.path(points, project);
    }

    const seen = [...placed.values()].filter(({ body, x, y, size }) => {
      const chosen = body.id === this.selected || body.id === this.reference;
      if (this.hidden.has(body.kind) && !chosen) return false;
      const edge = size + 40;
      return x > -edge && x < width + edge && y > -edge && y < height + edge;
    });
    const stacks = stackBodies(seen, this.selected, ({ body }) => folded(body));
    this.drawn = stacks.map((group) => {
      const lead = group[0]!;
      lead.folded = group.filter(({ body }) => folded(body)).length;
      lead.members = group.map(({ body }) => body);
      return lead;
    });
    this.drawn.sort((a, b) => b.depth - a.depth);
    for (const item of this.drawn) {
      this.drawBehind(item);
      this.drawBody(item);
    }
    if (this.waiting) this.drawBody({ ...UNKNOWN_STAR, x: width / 2, y: height / 2 });
    if (cross) return c.restore();
    this.drawMeasure(project, near);
    this.drawMarks();
    this.drawLabels();
    this.events.onTurn?.(Math.round(compassTurn(this.camera)));
  }

  /** 叠着别的实体：后面错开露出最多两个图标 */
  private drawBehind({ members: all, folded, x, y }: Drawn) {
    const members = all.slice(0, all.length - folded);
    const c = this.context;
    c.globalAlpha = 0.65;
    // 先露出别的种类
    const kinds = [...new Set(members.map(({ kind }) => kind))].slice(1);
    const shown = [...kinds, ...members.slice(1).map(({ kind }) => kind)].slice(0, 2);
    for (const step of [2, 1]) {
      const kind = shown[step - 1];
      const icon = members[step] && kind && this.icons.get(kind);
      if (!icon || !icon.complete || !icon.naturalWidth) continue;
      c.drawImage(icon, Math.round(x - 8 + step * 5), Math.round(y - 8 - step * 5), 16, 16);
    }
    c.globalAlpha = 1;
  }

  private loadModels() {
    if (this.modelsAsked || this.paused) return;
    this.modelsAsked = true;
    const ticket = this.asking;
    loadSimpleModels()
      .then((Models) => {
        if (this.disposed || ticket !== this.asking || !Models) return;
        this.models = new Models(() => this.requestDraw());
        this.preload();
        this.requestDraw();
      })
      // 浏览器不支持 WebGL 时一直用图标
      .catch((error: unknown) => console.warn('[system map] models are off:', error));
  }

  /** 这个实体放大后画什么；只有图标的是空的 */
  private partsOf({ id, kind, look, model }: SystemBody): readonly SimplePart[] {
    // 虫洞效应在地图上只画光
    if (kind === 'effect') return [];
    if (look) return [{ graphicID: look.recipe, ball: { pattern: look.pattern } }];
    if (kind === 'station' || kind === 'gate') {
      return model?.graphicID && model.radius ? [{ graphicID: model.graphicID }] : [];
    }
    if (kind !== 'belt') return [];
    let rocks = this.rocks.get(id);
    if (!rocks) this.rocks.set(id, (rocks = beltRocks(id)));
    return rocks;
  }

  /** 选中的马上开始下载，不等放大 */
  private preload() {
    const body = this.byID.get(this.selected ?? 0);
    const parts = body ? this.partsOf(body) : [];
    if (!parts.length) return;
    if (this.models) this.models.preload(parts);
    else this.loadModels();
  }

  /** 画客户端里的低精度模型；没有、还没下载完时返回 false，照旧画图标 */
  private drawModel(
    { x, y, size }: Drawn,
    parts: readonly SimplePart[],
    extent: number,
    light: Vec3,
  ): boolean {
    if (!this.models) {
      this.loadModels();
      return false;
    }
    const { right, up, forward } = cameraAxes(this.camera);
    const pose = { right, up, toward: scale(forward, -1) };
    return this.models.draw(this.context, this.view, pose, {
      parts,
      x,
      y,
      radius: size,
      extent,
      light,
    });
  }

  /** 恒星、行星、卫星：一个球加客户端里的低清贴图 */
  private drawBall(item: Drawn, light: Vec3): boolean {
    return !!item.body.look && this.drawModel(item, this.partsOf(item.body), 1, light);
  }

  private drawBody(item: Drawn) {
    const c = this.context;
    const { body, x, y } = item;
    if (body.kind === 'star' || body.kind === 'effect') {
      const core = Math.max(item.size, body.kind === 'star' ? 5 : 4);
      const color =
        body.kind === 'star'
          ? starColor(body.typeID, body.star?.temperature)
          : effectColor(body.typeID);
      const glow = c.createRadialGradient(x, y, 0, x, y, core * 3.2);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.28, color);
      glow.addColorStop(0.34, `${color}66`);
      glow.addColorStop(1, `${color}00`);
      c.fillStyle = glow;
      c.beginPath();
      c.arc(x, y, core * 3.2, 0, Math.PI * 2);
      c.fill();
      if (body.typeID === BLACK_HOLE) {
        c.fillStyle = '#000000';
        c.beginPath();
        c.arc(x, y, core * 0.95, 0, Math.PI * 2);
        c.fill();
      }
      item.size = core;
      if (body.kind === 'star' && core > 9) this.drawBall(item, [0, 0, 1]);
      return;
    }
    // 恒星在原点
    const light = scale(body.position, -1 / (length(body.position) || 1));
    if (item.size > BODY_FROM && this.drawBall(item, light)) return;
    if ((body.kind === 'station' || body.kind === 'gate') && item.size > MODEL_FROM) {
      const parts = this.partsOf(body);
      if (parts.length && this.drawModel(item, parts, body.model!.radius!, light)) return;
    }
    if (body.kind === 'belt' && item.size > BELT_FROM) {
      if (this.drawModel(item, this.partsOf(body), 1, light)) return;
    }
    const icon = this.icons.get(body.kind);
    if ((body.kind === 'planet' || body.kind === 'moon') && item.size > BODY_FROM) {
      // 没有贴图、还没下载完：画单色的，向着恒星的一面亮
      const { right, up } = cameraAxes(this.camera);
      const shift = item.size * 0.65;
      const [lx, ly] = [x + dot(light, right) * shift, y - dot(light, up) * shift];
      const shade = c.createRadialGradient(lx, ly, 0, lx, ly, item.size * 1.7);
      const color = this.colorOf(body);
      shade.addColorStop(0, color);
      shade.addColorStop(0.45, color);
      shade.addColorStop(1, '#070a10');
      c.fillStyle = shade;
      c.beginPath();
      c.arc(x, y, item.size, 0, Math.PI * 2);
      c.fill();
    } else if (icon?.complete && icon.naturalWidth) {
      c.drawImage(icon, Math.round(x - 8), Math.round(y - 8), 16, 16);
      if (body.kind === 'planet') {
        c.fillStyle = this.colorOf(body);
        c.beginPath();
        c.arc(x, y, 3, 0, Math.PI * 2);
        c.fill();
      }
      item.size = 8;
    } else {
      c.fillStyle = this.colorOf(body);
      c.beginPath();
      c.arc(x, y, 3, 0, Math.PI * 2);
      c.fill();
      item.size = 4;
    }
  }

  /** 从参照点到选中实体的虚线和距离 */
  private drawMeasure(project: (p: Vec3) => Vec3, near: number) {
    const from = this.byID.get(this.reference ?? 0);
    const to = this.byID.get(this.selected ?? 0);
    const line =
      from && to && from !== to && clipNear(project(from.position), project(to.position), near);
    if (!line) return;
    const [a, b] = [toScreen(line[0], this.view), toScreen(line[1], this.view)];
    // 参照点可能远在画面外，文字放在选中的实体旁边一段固定距离处
    const long = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    const k = Math.min(0.5, 110 / long);
    const c = this.context;
    c.save();
    c.setLineDash([5, 5]);
    c.strokeStyle = 'rgba(53, 224, 255, 0.75)';
    c.beginPath();
    c.moveTo(...a);
    c.lineTo(...b);
    c.stroke();
    c.restore();
    const [x, y] = [b[0] + (a[0] - b[0]) * k, b[1] + (a[1] - b[1]) * k];
    this.text(this.measured, x, y - 8, '#35e0ff', 'center');
  }

  private drawMarks() {
    const c = this.context;
    for (const { body, members, x, y, size } of this.drawn) {
      const chosen = body.id === this.selected;
      const from = members.some(({ id }) => id === this.reference);
      if (!chosen && body.id !== this.hovered && !from) continue;
      c.strokeStyle = chosen ? '#ffffff' : from ? '#35e0ff' : '#8fb4d9';
      c.lineWidth = chosen ? 1.5 : 1;
      c.beginPath();
      c.arc(x, y, size + 5, 0, Math.PI * 2);
      c.stroke();
    }
  }

  private text(value: string, x: number, y: number, color: string, align: CanvasTextAlign) {
    const c = this.context;
    c.font = canvasFont('11px');
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    c.strokeText(value, x, y);
    c.fillStyle = color;
    c.fillText(value, x, y);
  }

  /** 指着的名称，或指着的天体旁边的名称 */
  private textAt: DrawnText = (x, y) => {
    const { left, top } = this.canvas.getBoundingClientRect();
    const found =
      this.written.find(
        ({ box }) =>
          x - left >= box[0] && x - left <= box[2] && y - top >= box[1] && y - top <= box[3],
      ) ?? this.written.find(({ id }) => id === this.hovered);
    if (!found) return undefined;
    const [x0, y0, x1, y1] = found.box;
    const box = { left: x0 + left, top: y0 + top, right: x1 + left, bottom: y1 + top };
    return {
      text: found.text,
      box: found.id === this.hovered ? aroundPointer(box, x, y) : box,
    };
  };

  private drawLabels() {
    this.written = [];
    const rank = ({ body }: Drawn) =>
      body.id === this.selected
        ? -2
        : body.id === this.hovered
          ? -1
          : BODY_ORDER.indexOf(body.kind);
    type Box = readonly [number, number, number, number];
    const crosses = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const taken: Box[] = [];
    // 文字也不压住别处的图标
    const icons = this.drawn.map((item) => {
      const half = Math.min(item.size, 8);
      const box: Box = [item.x - half, item.y - half, item.x + half, item.y + half];
      return { item, box };
    });
    const c = this.context;
    c.font = canvasFont('11px');
    for (const item of [...this.drawn].sort((a, b) => rank(a) - rank(b) || a.depth - b.depth)) {
      const active = rank(item) < 0;
      if (!this.labels && !active) continue;
      const more = item.members.length - 1;
      const behind = more - item.folded;
      const text = more ? `${item.body.name} +${more}` : item.body.name;
      const wide = c.measureText(text).width;
      // 后面露出的图标占着右上角
      const right = item.x + item.size + 5 + Math.min(behind, 2) * 5;
      const left = item.x - item.size - 5 - wide;
      // 先写在右边；右边放不下或被占了写在左边
      const boxes = [right, left].map((x): Box => [x, item.y - 7, x + wide, item.y + 7]);
      const inside = boxes.filter((box) => box[0] > 0 && box[2] < this.view.width);
      const free = inside.find(
        (box) =>
          !taken.some((other) => crosses(box, other)) &&
          !icons.some((other) => other.item !== item && crosses(box, other.box)),
      );
      const box = free ?? (active ? (inside[0] ?? boxes[0]) : undefined);
      if (!box) continue;
      taken.push(box);
      this.written.push({ id: item.body.id, text, box });
      this.text(text, box[0], item.y, active ? '#ffffff' : '#aebbd0', 'left');
    }
  }

  dispose() {
    this.disposed = true;
    this.models?.dispose();
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.detach();
    this.zooming.dispose();
    this.container.removeEventListener('keydown', this.keyDown);
    this.canvas.remove();
  }
}
