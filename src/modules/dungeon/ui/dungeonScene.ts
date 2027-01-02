/**
 * 副本地图的画布（Canvas 2D）：总览把各间按格子排开，单间按真实坐标摆图标。
 * 镜头、滚轮、点按和星图、星系内地图是同一套（src/shared/orbit）；只在画面有变化时画一帧。
 */
import {
  add,
  type Camera,
  cameraAxes,
  clipNear,
  compassTurn,
  depthIn,
  distance,
  dot,
  focalLength,
  scale,
  subtract,
  toCamera,
  toScreen,
  type Vec3,
} from '@/shared/orbit/camera';
import { canvasFont, whenMapFontsReady } from '@/shared/orbit/canvasFont';
import { KEY_PAN, KEY_TURN, mapKey } from '@/shared/orbit/keys';
import { MapZoom } from '@/shared/orbit/mapZoom';
import { attachMapPointer } from '@/shared/orbit/pointer';
import {
  drawGhost,
  type Ghost,
  ghostOf,
  planSlide,
  slidCamera,
  type Slide,
  type SlidePose,
  slidePose,
} from '@/shared/orbit/slide';
import type { MapMode } from '@/shared/route/types';
import type { Gate, Kind, Room, Thing } from '../domain/data';
import { thingsIn } from '../domain/data';
import {
  clearYaw,
  fitCamera,
  type Frame,
  framed,
  intoRing,
  LANDING_RADIUS,
  LEAST,
  rangeRings,
  RING,
  roomFrame,
  roomPlaces,
} from '../domain/layout';
import type { AbilityCode } from '../domain/spawns';
import { ABILITY_LOOK, abilityImage } from './abilityLook';
import { KIND_LOOK, kindIcons, LANDING_COLOR } from './kindLook';
import type { SceneModels } from './sceneModels';

export interface SceneEvents {
  /** 点了单间里的东西；点在空白处时没有 */
  onPick: (id: number | undefined) => void;
  /** 点了总览里的一间 */
  onRoom: (index: number) => void;
  /** 单间缩小到头后还在缩小：0 到 1，1 是该回总览了；离开这一头时没有 */
  onEdge: (share: number | undefined) => void;
  /** 视角转了多少度，给罗盘；北朝上时为 0 */
  onTurn: (degrees: number) => void;
}
/** 画面上写的字；换语言时整套换掉 */
export interface SceneTexts {
  room: (index: number) => string;
  /** 总览里房间名下面的一行 */
  about: (room: Room) => string;
  gate: (gate: Gate) => string;
  thing: (thing: Thing) => string;
  landing: string;
  /** 落点就是信标的位置时，写在信标周围的圈上 */
  landingNear: string;
  away: (meters: number) => string;
}
/** 正在看的那群怪离落点多远；不知道在哪边，画成落点周围的圈 */
export interface Band {
  room: number;
  /** 最近到最远（米） */
  range: readonly [number, number];
  text: string;
}
export interface SceneRats {
  /** 炮台 → 有哪些特殊能力 */
  marks: ReadonlyMap<number, readonly AbilityCode[]>;
  bands: readonly Band[];
  /** 刷怪点 → 第几波刷，写在旁边 */
  waves: ReadonlyMap<number, string>;
}
export interface SceneOptions {
  /** 不画、不能选中的种类；布景在里面时模型照画 */
  hidden: ReadonlySet<Kind>;
  /** 距离圈 */
  rings: boolean;
  /** 2D 从正上方看，拖动是平移，不能旋转 */
  mode: MapMode;
}

interface Drawn {
  x: number;
  y: number;
  /** 点按的范围（像素） */
  size: number;
  order: number;
  thing?: Thing;
  room?: number;
}
type Point = { x: number; y: number };
type Spot = [number, number];
type Box = [left: number, top: number, right: number, bottom: number];
type Angle = Pick<Camera, 'yaw' | 'pitch' | 'flat'>;

const BAND_COLOR = '#ff5a4f';
/** 刷怪点的圈：分散距离是实线，警戒距离是虚线；平时暗，选中时亮 */
const JITTER_DIM = 'rgba(255, 90, 79, 0.45)';
const AGGRESSION_DIM = 'rgba(255, 90, 79, 0.2)';
const WAVE_COLOR = '#ffb0aa';
/** 刷怪点的红点（像素）；和别的东西在同一点时只画外面这一圈 */
const SPAWN_DOT = 13;
/** 图上的能力图标（像素） */
const MARK = 14;
const BACKGROUND = '#0b0f16';
const OPEN: Angle = { yaw: 0, pitch: 0.62, flat: 0 };
const ABOVE: Angle = { yaw: 0, pitch: Math.PI / 2, flat: 1 };
const NEAREST = 1500;
/** 画模型时可以靠得更近：信标只有二十多米 */
const NEAREST_MODEL = 60;
/** 选中的圈最多占画面的几成 */
const MARK_SHARE = 0.4;
/** 最远拉到刚好放下时的几倍 */
const FARTHEST = 1.7;
const FLY_MS = 380;
/** 从一间滑到另一间 */
const SLIDE_MS = 700;
const PICK_RADIUS = 13;
const CIRCLE = 72;
/** 淡显的种类 */
const FAINT: Partial<Record<Kind, number>> = {
  structure: 0.4,
  scenery: 0.4,
  cloud: 0.22,
  unseen: 0.5,
};
/** 淡显的图标挤在一起时，这么近（像素）的只画一个 */
const CROWDED = 9;
/** 和落点一样高的不画竖线 */
const LEVEL = 400;
/** 总览里画成圆点的种类 */
const DOTS: ReadonlySet<Kind> = new Set([
  'gate',
  'sentry',
  'box',
  'boss',
  'spawn',
  'beacon',
  'ore',
]);

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const crosses = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export class DungeonScene {
  private canvas = document.createElement('canvas');
  private context = this.canvas.getContext('2d')!;
  private icons: ReadonlyMap<Kind, HTMLCanvasElement> = new Map();
  private view = { width: 1, height: 1 };
  private camera: Camera = { target: [0, 0, 0], ...OPEN, distance: 1e5 };
  private flight?: { from: Camera; to: Camera; start: number; then?: () => void };
  /** 正在从上一间滑过来；镜头已经是这一间的，只是画的时候挪开 */
  private sliding?: { slide: Slide; ghost: Ghost; start: number };
  private turned?: number;
  private rooms: Room[] = [];
  private places: Vec3[] = [];
  private frames: Frame[] = [];
  /** 刚打开时的镜头，最远能拉多远也按它算；房间、大小、俯视变了才重算 */
  private home: Camera = this.camera;
  /** 正在看第几间；没有就是总览 */
  private index?: number;
  private options: SceneOptions = { hidden: new Set(), rings: true, mode: '3d' };
  private models?: SceneModels;
  /** 这一帧画成模型的：编号 → 画面上的半径 */
  private sizes: ReadonlyMap<number, number> = new Map();
  private rats: SceneRats = { marks: new Map(), bands: [], waves: new Map() };
  private abilityIcons = new Map<AbilityCode, HTMLImageElement>();
  private picked: ReadonlySet<number> = new Set();
  private hovered?: number;
  private hoveredRoom?: number;
  private drawn: Drawn[] = [];
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchBegins = false;
  private frame = 0;
  private disposed = false;
  private motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  private observer: ResizeObserver;
  private detach: () => void;
  private readonly zooming = new MapZoom({
    room: () => ({
      nearer: Math.max(0, Math.log(this.camera.distance / this.nearest)),
      farther: Math.max(0, Math.log(this.farthest / this.camera.distance)),
    }),
    apply: (amount) => this.zoomBy(Math.exp(-amount)),
    wake: () => this.draw(),
    still: () => !!this.motion?.matches,
    edge: {
      side: 'farther',
      on: (share) => {
        if (this.index !== undefined && this.rooms.length > 1) this.events.onEdge(share);
      },
    },
  });

  constructor(
    private container: HTMLElement,
    private events: SceneEvents,
    private texts: SceneTexts,
  ) {
    const { canvas } = this;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    container.prepend(canvas);
    void whenMapFontsReady(() => this.draw());
    void kindIcons()
      .then((icons) => {
        this.icons = icons;
        this.draw();
      })
      .catch(() => undefined);
    canvas.addEventListener('pointerdown', this.pointerDown);
    canvas.addEventListener('pointermove', this.pointerMove);
    canvas.addEventListener('pointerup', this.pointerUp);
    canvas.addEventListener('pointercancel', this.pointerUp);
    canvas.addEventListener('pointerleave', this.pointerLeave);
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    container.addEventListener('keydown', this.keyDown);
    this.detach = attachMapPointer(canvas, {
      click: (x, y) => {
        const item = this.pick(x, y);
        if (item?.room !== undefined) this.events.onRoom(item.room);
        else this.events.onPick(item?.thing?.id);
      },
      doubleClick: (x, y) => {
        const { thing } = this.pick(x, y) ?? {};
        if (thing) this.focus(thing.id);
      },
      menu: () => undefined,
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  // ---------- 数据 ----------

  setTexts(texts: SceneTexts) {
    this.texts = texts;
    this.draw();
  }

  /** 换副本：直接到位 */
  setRooms(rooms: Room[], index: number | undefined) {
    this.rooms = rooms;
    this.places = roomPlaces(rooms);
    this.frames = rooms.map(roomFrame);
    this.index = index;
    this.sliding = undefined;
    this.models?.renew();
    this.jump(this.settle());
  }

  /** 进一间，或回总览（不给） */
  show(index: number | undefined) {
    const entering = !!this.flight?.then;
    if (index === this.index && !entering) return;
    const from = this.index;
    const slide = this.slideTo(from, index);
    const ghost = slide && ghostOf(this.canvas, slide);
    this.sliding = undefined;
    this.models?.renew();
    this.hovered = this.hoveredRoom = undefined;
    if (this.motion?.matches) {
      this.index = index;
      return this.jump(this.settle());
    }
    // 没转过的换成那边自己的角度，转过的照旧
    const untouched = this.angle.yaw === this.level.yaw && this.angle.pitch === this.level.pitch;
    const angle = untouched ? this.levelOf(index) : this.angle;
    const near = (room: number): Camera =>
      fitCamera([this.places[room]!], angle, this.view, { margin: RING * 0.8, least: 0 });
    if (index !== undefined && from === undefined) {
      // 靠近这一间，圈正好放满画面时换成真实坐标
      this.fly(near(index), () => {
        this.index = index;
        this.jump(this.settle(this.angle));
      });
      return;
    }
    if (index === undefined && from !== undefined) this.camera = near(from);
    this.index = index;
    const next = this.settle(angle);
    if (index === undefined) return this.fly(next);
    this.jump(next);
    if (slide && ghost) this.sliding = { slide, ghost, start: performance.now() };
  }

  /** 从一间到另一间往哪边滑：按总览里两间的方向 */
  private slideTo(from: number | undefined, to: number | undefined): Slide | undefined {
    if (from === undefined || to === undefined || this.motion?.matches) return undefined;
    const way = subtract(this.places[to]!, this.places[from]!);
    const toward = (camera: Camera): Spot => {
      const { right, up } = cameraAxes(camera);
      return [dot(way, right), -dot(way, up)];
    };
    const seen = toward(this.camera);
    // 正对着看过去时没有左右上下，按俯视的方向
    const level = Math.hypot(...seen) > Math.hypot(...way) * 1e-3;
    return planSlide(level ? seen : toward({ ...this.camera, ...ABOVE }), this.view);
  }

  /** 到了就结束；没到，这一帧挪到哪里 */
  private stepSlide(): SlidePose | undefined {
    const { sliding } = this;
    if (!sliding) return undefined;
    const t = (performance.now() - sliding.start) / SLIDE_MS;
    if (t < 1) return slidePose(sliding.slide, t);
    this.sliding = undefined;
    return undefined;
  }

  setOptions(options: SceneOptions) {
    const turned = options.mode !== this.options.mode;
    this.options = options;
    if (turned) this.turn(this.level);
    this.draw();
  }

  /** 只转角度，焦点和远近不变 */
  private turn(angle: Partial<Angle>) {
    const { flight } = this;
    // 正在进一间：先进去
    if (flight?.then) {
      this.flight = undefined;
      flight.then();
    } else this.finishFlight();
    this.fly({ ...this.camera, ...angle });
  }
  /** 转回北朝上 */
  faceNorth() {
    this.turn({ yaw: 0 });
  }
  /** 转到正上方，北朝上 */
  lookDown() {
    this.turn({ yaw: 0, pitch: Math.PI / 2 });
  }

  /** 不给就只画图标；换掉的由调用的一方释放 */
  setModels(models: SceneModels | undefined) {
    this.models = models;
    this.sizes = new Map();
    if (this.camera.distance < this.nearest) this.zoomBy(1);
    this.draw();
  }

  /** 申请重画 */
  refresh() {
    this.draw();
  }

  setRats(rats: SceneRats) {
    // 还没动过镜头的，重新取景把圈放进来
    const untouched = (this.flight?.to ?? this.camera) === this.home;
    this.rats = rats;
    if (untouched && this.index !== undefined && this.rooms.length)
      this.jump(this.settle(this.angle));
    for (const code of new Set([...rats.marks.values()].flat())) {
      if (this.abilityIcons.has(code)) continue;
      void abilityImage(code)
        .then((image) => {
          this.abilityIcons.set(code, image);
          this.draw();
        })
        .catch(() => undefined);
    }
    this.draw();
  }

  setPicked(ids: Iterable<number>) {
    this.picked = new Set(ids);
    this.draw();
  }

  /** 把一样东西放到画面中间 */
  focus(id: number) {
    const thing = this.index === undefined ? undefined : this.things.find((item) => item.id === id);
    if (thing) this.fly({ ...this.camera, target: thing.at });
  }

  /** 回到刚打开时的取景 */
  reset() {
    this.fly(this.settle());
  }

  private get things(): Thing[] {
    return this.index === undefined ? [] : thingsIn(this.rooms[this.index]!);
  }

  // ---------- 镜头 ----------

  private get angle(): Angle {
    const { yaw, pitch, flat } = this.flight?.to ?? this.camera;
    return { yaw, pitch, flat };
  }

  /** 刚打开时的角度 */
  private get level(): Angle {
    return this.levelOf(this.index);
  }
  private levelOf(index: number | undefined): Angle {
    if (this.options.mode === '2d') return ABOVE;
    return index === undefined ? { ...OPEN, yaw: clearYaw(this.places, OPEN) } : OPEN;
  }

  /** 重算刚打开时的镜头；不给角度就用默认的 */
  private settle(from: Angle = this.level): Camera {
    const { index, places, rooms, view } = this;
    this.home =
      index === undefined
        ? fitCamera(places, from, view, { margin: RING * 1.3, least: RING * 2 })
        : fitCamera([...framed(rooms[index]!), ...this.bandEdges(rooms[index]!)], from, view, {
            margin: LANDING_RADIUS,
            least: LEAST,
          });
    return this.home;
  }
  private bandEdges({ index, landing }: Room): Vec3[] {
    if (!landing) return [];
    const far = Math.max(
      0,
      ...this.rats.bands.filter(({ room }) => room === index).map(({ range }) => range[1]),
    );
    const ends: Vec3[] = [
      [far, 0, 0],
      [-far, 0, 0],
      [0, 0, far],
      [0, 0, -far],
    ];
    return far ? ends.map((end) => add(landing.at, end)) : [];
  }

  private get farthest(): number {
    return Math.max(this.home.distance * FARTHEST, this.ringsFit());
  }
  /** 刚打开时不为警戒距离的圈缩小，但要能拉远到整个圈都看得见 */
  private ringsFit(): number {
    if (this.index === undefined || this.options.hidden.has('spawn')) return 0;
    const { spawns } = this.rooms[this.index]!;
    const reach = Math.max(
      0,
      ...spawns.map(({ at, aggression }) =>
        aggression ? aggression + distance(at, this.home.target) : 0,
      ),
    );
    const half = Math.max(40, Math.min(this.view.width, this.view.height) / 2 - 56);
    return (reach * focalLength(this.view)) / half;
  }
  private get nearest(): number {
    return this.index === undefined
      ? Math.min(this.home.distance, (RING * focalLength(this.view)) / (this.view.height / 3))
      : this.models
        ? NEAREST_MODEL
        : NEAREST;
  }

  private jump(camera: Camera) {
    this.land();
    this.camera = camera;
    this.draw();
  }

  private land() {
    this.flight = undefined;
    this.zooming.stop();
    this.zooming.release();
  }

  /** 移动途中又有操作：直接到位；只是在转角度的停在转到的地方，不跳 */
  private finishFlight() {
    const { flight } = this;
    this.flight = undefined;
    if (!flight) return;
    const { from, to } = flight;
    const turning =
      from.distance === to.distance &&
      from.flat === to.flat &&
      from.target.every((value, i) => value === to.target[i]);
    if (!turning) this.camera = to;
  }

  private fly(to: Camera, then?: () => void) {
    this.land();
    if (this.motion?.matches) {
      this.camera = to;
      then?.();
    } else {
      const { yaw } = this.camera;
      const turn = to.yaw + Math.atan2(Math.sin(yaw - to.yaw), Math.cos(yaw - to.yaw));
      this.flight = { from: { ...this.camera, yaw: turn }, to, start: performance.now(), then };
    }
    this.draw();
  }

  private stepFlight() {
    const { flight } = this;
    if (!flight) return;
    const t = Math.min(1, (performance.now() - flight.start) / FLY_MS);
    const k = t * t * (3 - 2 * t);
    const { from, to } = flight;
    this.camera = {
      target: add(from.target, scale(subtract(to.target, from.target), k)),
      yaw: mix(from.yaw, to.yaw, k),
      pitch: mix(from.pitch, to.pitch, k),
      flat: mix(from.flat ?? 0, to.flat ?? 0, k),
      distance: from.distance * (to.distance / from.distance) ** k,
    };
    if (t < 1) return this.draw();
    this.flight = undefined;
    this.camera = to;
    flight.then?.();
  }

  private zoomBy(factor: number) {
    const next = Math.min(this.farthest, Math.max(this.nearest, this.camera.distance * factor));
    this.camera = { ...this.camera, distance: next };
    this.draw();
  }

  private rotate(dx: number, dy: number) {
    this.camera = {
      ...this.camera,
      yaw: (this.camera.yaw - dx * 0.006) % (Math.PI * 2),
      pitch: Math.min(Math.PI / 2, Math.max(-Math.PI / 2, this.camera.pitch + dy * 0.006)),
    };
  }

  private pan(dx: number, dy: number) {
    const { right, up } = cameraAxes(this.camera);
    const k = this.camera.distance / focalLength(this.view);
    const shift = add(scale(right, dx * k), scale(up, -dy * k));
    this.camera = { ...this.camera, target: subtract(this.camera.target, shift) };
  }

  // ---------- 操作 ----------

  private local(event: MouseEvent) {
    const box = this.canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private pointerDown = (event: PointerEvent) => {
    this.canvas.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, this.local(event));
    this.pinchBegins = this.pointers.size === 2;
    // 正在进一间时不打断
    if (this.flight?.then) return;
    this.finishFlight();
    this.land();
  };

  private pointerMove = (event: PointerEvent) => {
    const now = this.local(event);
    const before = this.pointers.get(event.pointerId);
    if (!before) return this.hover(this.pick(now.x, now.y));
    if (this.flight) return;
    const [dx, dy] = [now.x - before.x, now.y - before.y];
    const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
    this.pointers.set(event.pointerId, now);
    if (other) {
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(now.x - other.x, now.y - other.y);
      this.pan(dx / 2, dy / 2);
      if (was > 0 && is > 0) {
        this.zooming.pinch(Math.log(is / was), this.pinchBegins);
        this.pinchBegins = false;
        this.zoomBy(was / is);
      }
    } else if (this.options.mode === '2d' || event.buttons & 6 || event.shiftKey) this.pan(dx, dy);
    else this.rotate(dx, dy);
    this.draw();
  };

  private pointerUp = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
  };

  private pointerLeave = () => this.hover(undefined);

  private hover(item: Drawn | undefined) {
    this.canvas.style.cursor = item ? 'pointer' : 'grab';
    if (item?.thing?.id === this.hovered && item?.room === this.hoveredRoom) return;
    this.hovered = item?.thing?.id;
    this.hoveredRoom = item?.room;
    this.draw();
  }

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    if (this.flight?.then) return;
    this.finishFlight();
    this.zooming.wheel(event);
  };

  private keyDown = (event: KeyboardEvent) => {
    const key = mapKey(event);
    if (!key) return;
    event.preventDefault();
    if (this.flight?.then) return;
    this.finishFlight();
    if ('zoom' in key) return this.zooming.key(key.zoom, event.repeat);
    this.zooming.stop();
    this.zooming.release();
    const [dx, dy] = key.move;
    if (this.options.mode === '2d') this.pan(-dx * KEY_PAN, -dy * KEY_PAN);
    else this.rotate(dx * KEY_TURN, dy * KEY_TURN);
    this.draw();
  };

  private pick(x: number, y: number): Drawn | undefined {
    let best: Drawn | undefined;
    let least = Infinity;
    for (const item of this.drawn) {
      const far = Math.hypot(item.x - x, item.y - y);
      if (far > item.size) continue;
      // 大的模型按比例算，里面的小东西先选中
      const gap = (far / item.size) * Math.min(item.size, PICK_RADIUS);
      // 淡显的和刷怪点让着别的
      const kind = item.thing?.kind;
      const score = gap + (kind && (kind === 'spawn' || FAINT[kind]) ? PICK_RADIUS : 0);
      if (score < least) {
        least = score;
        best = item;
      }
    }
    return best;
  }

  // ---------- 绘制 ----------

  private resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const before = this.view;
    this.view = {
      width: Math.max(1, this.container.clientWidth),
      height: Math.max(1, this.container.clientHeight),
    };
    this.canvas.width = Math.round(this.view.width * ratio);
    this.canvas.height = Math.round(this.view.height * ratio);
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (this.rooms.length) {
      // 画面大小变了，原来放得下的还放得下
      const { distance } = this.home;
      const next = this.settle(this.angle);
      this.camera =
        before.width <= 1
          ? next
          : { ...this.camera, distance: (this.camera.distance * next.distance) / distance };
    }
    this.draw();
  }

  /** 申请画一帧 */
  private draw() {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.stepFlight();
      this.zooming.step();
      this.zooming.check();
      this.paint();
    });
  }

  private paint() {
    const c = this.context;
    c.fillStyle = BACKGROUND;
    c.fillRect(0, 0, this.view.width, this.view.height);
    this.drawn = [];
    if (!this.rooms.length) return;
    const turned = Math.round(compassTurn(this.camera));
    if (turned !== this.turned) this.events.onTurn((this.turned = turned));
    if (this.index === undefined) return this.paintAll();
    const room = this.rooms[this.index]!;
    const step = this.stepSlide();
    if (!step) return this.paintRoom(room);
    const { camera } = this;
    drawGhost(c, this.sliding!.ghost, step.old, this.view);
    this.camera = slidCamera(camera, step.next, this.view);
    this.paintRoom(room);
    this.camera = camera;
    this.draw();
  }

  private get near(): number {
    return this.camera.distance * 0.02;
  }

  /** 一点画在哪里；在镜头后面时没有 */
  private spot(at: Vec3): { x: number; y: number; k: number } | undefined {
    const p = toCamera(this.camera)(at);
    if (p[2] < this.near) return undefined;
    const [x, y] = toScreen(p, this.view);
    return { x, y, k: focalLength(this.view) / p[2] };
  }

  private line(a: Vec3, b: Vec3, color: string, width: number, dash: number[] = []) {
    const project = toCamera(this.camera);
    const cut = clipNear(project(a), project(b), this.near);
    if (!cut) return;
    const c = this.context;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash);
    c.beginPath();
    c.moveTo(...toScreen(cut[0], this.view));
    c.lineTo(...toScreen(cut[1], this.view));
    c.stroke();
    c.setLineDash([]);
  }

  /** 平放在 `center` 那个高度的圆；返回画面上最低的地方 */
  private circle(center: Vec3, radius: number, color: string, width: number, fill?: string) {
    const project = toCamera(this.camera);
    const c = this.context;
    const points = Array.from({ length: CIRCLE + 1 }, (_, i) => {
      const angle = (i / CIRCLE) * Math.PI * 2;
      return project(add(center, [Math.cos(angle) * radius, 0, Math.sin(angle) * radius]));
    });
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    let last: Spot | undefined;
    let low = -Infinity;
    for (let i = 1; i < points.length; i++) {
      const cut = clipNear(points[i - 1]!, points[i]!, this.near);
      if (!cut) {
        last = undefined;
        continue;
      }
      const [from, to] = [toScreen(cut[0], this.view), toScreen(cut[1], this.view)];
      if (!last || last[0] !== from[0] || last[1] !== from[1]) c.moveTo(...from);
      c.lineTo(...to);
      last = to;
      low = Math.max(low, to[1]);
    }
    if (fill && points.every((point) => point[2] >= this.near)) {
      c.fillStyle = fill;
      c.fill();
    }
    c.stroke();
    return low;
  }

  private text(
    value: string,
    x: number,
    y: number,
    color: string,
    align: CanvasTextAlign = 'left',
    style = '11px',
  ) {
    const c = this.context;
    c.font = canvasFont(style);
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    c.strokeText(value, x, y);
    c.fillStyle = color;
    c.fillText(value, x, y);
  }

  private paintAll() {
    const { rooms, places, frames } = this;
    // 门连线：从门在圈里的位置到下一间的中心
    for (const room of rooms) {
      for (const gate of room.gates) {
        if (gate.to === undefined) continue;
        const from = intoRing(places[room.index]!, frames[room.index]!, gate.at);
        const to = places[gate.to]!;
        const way = subtract(to, from);
        const long = Math.hypot(...way) || 1;
        const edge = add(from, scale(way, Math.max(0, (long - RING) / long)));
        const active = this.hoveredRoom === room.index || this.hoveredRoom === gate.to;
        const color = active ? '#8be4ff' : 'rgba(79, 209, 255, 0.65)';
        this.line(from, edge, color, active ? 2 : 1.4, gate.sure ? [] : [5, 4]);
        this.arrow(from, edge, color);
      }
    }
    const depth = depthIn(this.camera);
    const order = rooms.map((_, i) => i).sort((a, b) => depth(places[b]!) - depth(places[a]!));
    const lows = new Map(
      order.map((index) => [index, this.paintNode(rooms[index]!, places[index]!, frames[index]!)]),
    );
    const taken: Box[] = [];
    const written: { room: Room; x: number; y: number; active: boolean }[] = [];
    // 近的后画、盖在上面，字也先写近的；名称都写，下面一行有空才写
    for (const index of order.reverse()) {
      const spot = this.spot(places[index]!);
      if (!spot) continue;
      const { x, y, k } = spot;
      const active = index === this.hoveredRoom;
      const under = lows.get(index)! + 11;
      const color = active ? '#ffffff' : '#d5deeb';
      this.label(this.texts.room(index), x, under, color, '600 12px', taken, true);
      written.push({ room: rooms[index]!, x, y: under + 15, active });
      this.drawn.push({ x, y, size: RING * k, order: depth(places[index]!), room: index });
    }
    for (const { room, x, y, active } of written) {
      const about = this.texts.about(room);
      if (about) this.label(about, x, y, '#8d9ab0', '11px', taken, active);
    }
  }

  /** 居中写一行；和已经写的字叠在一起时不写，除非一定要写 */
  private label(
    text: string,
    x: number,
    y: number,
    color: string,
    style: string,
    taken: Box[],
    force: boolean,
  ) {
    this.context.font = canvasFont(style);
    const half = this.context.measureText(text).width / 2;
    const box: Box = [x - half, y - 7, x + half, y + 7];
    if (!force && taken.some((other) => crosses(box, other))) return;
    taken.push(box);
    this.text(text, x, y, color, 'center', style);
  }

  private arrow(from: Vec3, to: Vec3, color: string) {
    const [a, b] = [this.spot(from), this.spot(to)];
    if (!a || !b) return;
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long < 14) return;
    const [ux, uy] = [(b.x - a.x) / long, (b.y - a.y) / long];
    const c = this.context;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(b.x, b.y);
    c.lineTo(b.x - ux * 9 - uy * 4, b.y - uy * 9 + ux * 4);
    c.lineTo(b.x - ux * 9 + uy * 4, b.y - uy * 9 - ux * 4);
    c.fill();
  }

  /** 返回圈在画面上最低的地方 */
  private paintNode(room: Room, place: Vec3, frame: Frame): number {
    const { hidden } = this.options;
    const active = room.index === this.hoveredRoom;
    const low = this.circle(
      place,
      RING,
      active ? '#8fb4d9' : '#3a4a63',
      active ? 2 : 1.2,
      'rgba(27, 37, 53, 0.55)',
    );
    const c = this.context;
    for (const thing of thingsIn(room)) {
      if (!DOTS.has(thing.kind) || hidden.has(thing.kind)) continue;
      const at = intoRing(place, frame, thing.at);
      if (Math.hypot(at[0] - place[0], at[2] - place[2]) > RING) continue;
      const spot = this.spot(at);
      if (!spot) continue;
      c.fillStyle = KIND_LOOK[thing.kind].color;
      c.globalAlpha = thing.kind === 'ore' ? 0.5 : 0.9;
      c.beginPath();
      const size = Math.min(thing.kind === 'gate' ? 4 : 2.6, Math.max(1.2, spot.k * 1200));
      c.arc(spot.x, spot.y, size, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    const landing = room.landing && this.spot(intoRing(place, frame, room.landing.at));
    if (landing) {
      const size = Math.min(5, Math.max(2.5, landing.k * 1800));
      if (this.onBeacon(room)) {
        c.strokeStyle = LANDING_COLOR;
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(landing.x, landing.y, size + 1, 0, Math.PI * 2);
        c.stroke();
      } else this.star(landing.x, landing.y, size);
    }
    return low;
  }

  /** 落点取的是信标的位置，信标也画着：不画星标，只画它周围的圈 */
  private onBeacon({ landing }: Room) {
    return !!landing?.beacon && !this.options.hidden.has('beacon');
  }

  private star(x: number, y: number, r: number) {
    const c = this.context;
    c.fillStyle = LANDING_COLOR;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const [angle, long] = [(i * Math.PI) / 4, i % 2 ? r * 0.38 : r];
      c.lineTo(x + Math.sin(angle) * long, y - Math.cos(angle) * long);
    }
    c.fill();
  }

  private paintRoom(room: Room) {
    const { hidden, rings } = this.options;
    const c = this.context;
    const ground = room.landing?.at;
    if (ground && rings) {
      for (const radius of rangeRings(this.frames[room.index]!, ground)) {
        this.circle(ground, radius, 'rgba(98, 224, 138, 0.2)', 1);
        const spot = this.spot(add(ground, [0, 0, -radius]));
        if (spot) this.text(this.texts.away(radius), spot.x, spot.y, '#5f9d77', 'center', '10px');
      }
    }
    if (ground) this.paintBands(room.index, ground);
    this.paintModels(room);
    this.paintSpawnRings(room);
    const low =
      ground && this.circle(ground, LANDING_RADIUS, LANDING_COLOR, 1.4, 'rgba(98, 224, 138, 0.12)');

    const depth = depthIn(this.camera);
    const crowd = new Set<string>();
    for (const thing of thingsIn(room)) {
      if (hidden.has(thing.kind)) continue;
      const spot = this.spot(thing.at);
      if (!spot) continue;
      const { x, y } = spot;
      if (x < -20 || y < -20 || x > this.view.width + 20 || y > this.view.height + 20) continue;
      const marked = this.picked.has(thing.id) || thing.id === this.hovered;
      const size = this.sizes.get(thing.id);
      if (FAINT[thing.kind] && !marked && !size) {
        const cell = `${thing.kind} ${Math.round(x / CROWDED)} ${Math.round(y / CROWDED)}`;
        if (crowd.has(cell)) continue;
        crowd.add(cell);
      }
      this.drawn.push({
        x,
        y,
        size: Math.max(PICK_RADIUS, (size ?? 0) * 0.6),
        order: depth(thing.at),
        thing,
      });
    }
    // 远的先画；刷怪点常和炮台、箱子在同一处，垫在最下面
    const under = ({ thing }: Drawn) => Number(thing!.kind !== 'spawn');
    this.drawn.sort((a, b) => under(a) - under(b) || b.order - a.order);
    if (ground) this.paintStems(ground);
    const taken = new Set(
      this.drawn.flatMap(({ thing }) =>
        thing!.kind === 'spawn' || FAINT[thing!.kind] ? [] : [String(thing!.at)],
      ),
    );
    for (const { thing, x, y } of this.drawn) {
      this.paintThing(thing!, x, y, taken.has(String(thing!.at)));
      this.paintMarks(thing!.id, x, y, PICK_RADIUS);
    }
    const spot = ground && this.spot(ground);
    const near = this.onBeacon(room);
    if (spot && !near) this.star(spot.x, spot.y, 8);
    this.paintMeasure(ground);
    this.paintLabels(spot, near ? low : undefined);
    c.globalAlpha = 1;
  }

  private paintModels(room: Room) {
    const { hidden } = this.options;
    this.sizes =
      this.models?.paint(
        this.context,
        this.camera,
        this.view,
        thingsIn(room).filter(({ kind }) => kind === 'scenery' || !hidden.has(kind)),
      ) ?? this.sizes;
  }

  /** 刷怪点的分散距离和警戒距离；选中（或指着）这一点上的任何东西时变亮 */
  private paintSpawnRings(room: Room) {
    if (this.options.hidden.has('spawn')) return;
    const active = new Set(
      thingsIn(room)
        .filter(({ id }) => this.picked.has(id) || id === this.hovered)
        .map(({ at }) => String(at)),
    );
    const bright = ({ at }: Thing) => active.has(String(at));
    // 亮的后画，盖在暗的上面
    for (const spawn of [...room.spawns].sort((a, b) => Number(bright(a)) - Number(bright(b)))) {
      const on = bright(spawn);
      if (spawn.aggression) {
        this.context.setLineDash([6, 6]);
        this.circle(spawn.at, spawn.aggression, on ? BAND_COLOR : AGGRESSION_DIM, on ? 1.8 : 1);
        this.context.setLineDash([]);
      }
      if (spawn.jitter)
        this.circle(spawn.at, spawn.jitter, on ? BAND_COLOR : JITTER_DIM, on ? 2 : 1.2);
    }
  }

  /** 怪群的距离：最近和最远各一个虚线圈，字写在外圈的右边 */
  private paintBands(room: number, ground: Vec3) {
    const { right } = cameraAxes(this.camera);
    for (const { range, text } of this.rats.bands.filter((band) => band.room === room)) {
      this.context.setLineDash([6, 6]);
      for (const meters of new Set(range)) if (meters) this.circle(ground, meters, BAND_COLOR, 2);
      this.context.setLineDash([]);
      const long = Math.hypot(right[0], right[2]) || 1;
      const edge: Vec3 = [(right[0] / long) * range[1], 0, (right[2] / long) * range[1]];
      const spot = this.spot(add(ground, edge));
      if (spot) this.text(text, spot.x - 6, spot.y - 9, '#ffffff', 'right');
    }
  }

  /** 这里的怪有哪些能力：扰频红圈、扰断橙圈，图标排在上面 */
  private paintMarks(id: number, x: number, y: number, size: number) {
    const codes = this.rats.marks.get(id);
    if (!codes?.length) return;
    const c = this.context;
    const rings = codes.flatMap((code) => ABILITY_LOOK[code].color ?? []);
    rings.forEach((color, i) => {
      c.strokeStyle = color;
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(x, y, size + 3 + i * 4, 0, Math.PI * 2);
      c.stroke();
    });
    const top = y - size - rings.length * 4 - MARK - 2;
    codes.forEach((code, i) => {
      const left = x + (i - codes.length / 2) * (MARK + 1);
      const icon = this.abilityIcons.get(code);
      c.fillStyle = ABILITY_LOOK[code].color ?? 'rgba(20, 28, 40, 0.9)';
      c.fillRect(left, top, MARK, MARK);
      if (icon) c.drawImage(icon, left, top, MARK, MARK);
    });
  }

  /** 从要紧的东西垂到落点那个高度，看得出高低 */
  private paintStems([, height]: Vec3) {
    if (this.options.mode === '2d') return;
    for (const { thing } of this.drawn) {
      const { at, kind, id } = thing!;
      if (FAINT[kind] || kind === 'ore' || Math.abs(at[1] - height) < LEVEL) continue;
      const foot: Vec3 = [at[0], height, at[2]];
      const strong = this.picked.has(id) || id === this.hovered;
      this.line(at, foot, strong ? 'rgba(200, 215, 235, 0.7)' : 'rgba(140, 160, 190, 0.25)', 1);
    }
  }

  /** `shared`：和别的东西在同一点的刷怪点，只画外面的圈 */
  private paintThing(thing: Thing, x: number, y: number, shared: boolean) {
    const c = this.context;
    const { kind, id } = thing;
    const chosen = this.picked.has(id);
    const marked = chosen || id === this.hovered;
    c.globalAlpha = marked ? 1 : (FAINT[kind] ?? 1);
    const { color } = KIND_LOOK[kind];
    if (kind === 'spawn') {
      c.fillStyle = marked ? 'rgba(255, 90, 79, 0.3)' : 'rgba(255, 90, 79, 0.13)';
      c.strokeStyle = color;
      c.lineWidth = marked ? 2 : 1;
      c.beginPath();
      c.arc(x, y, SPAWN_DOT, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      if (shared) return void (c.globalAlpha = 1);
    }
    const size = this.sizes.get(id);
    const icon = this.icons.get(kind);
    if (size) c.globalAlpha = 1;
    else if (icon) c.drawImage(icon, Math.round(x - 8), Math.round(y - 8), 16, 16);
    else {
      c.fillStyle = color;
      c.fillRect(x - 3, y - 3, 6, 6);
    }
    c.globalAlpha = 1;
    if (marked && kind !== 'spawn') {
      c.strokeStyle = chosen ? '#ffffff' : '#8fb4d9';
      c.lineWidth = chosen ? 1.5 : 1;
      c.beginPath();
      c.arc(x, y, this.ringOf(id), 0, Math.PI * 2);
      c.stroke();
    }
  }

  /** 选中的圈多大：画成模型的跟着模型 */
  private ringOf(id: number): number {
    const most = Math.min(this.view.width, this.view.height) * MARK_SHARE;
    return Math.max(12, Math.min(this.sizes.get(id) ?? 0, most));
  }

  /** 选中一样东西时，从落点拉一条线写距离 */
  private paintMeasure(ground: Vec3 | undefined) {
    if (!ground || this.picked.size !== 1) return;
    const thing = this.drawn.find((item) => this.picked.has(item.thing!.id))?.thing;
    if (!thing) return;
    this.line(ground, thing.at, 'rgba(53, 224, 255, 0.75)', 1.2, [5, 5]);
    const [a, b] = [this.spot(ground), this.spot(thing.at)];
    if (!a || !b || thing.away === undefined || Math.hypot(a.x - b.x, a.y - b.y) < 40) return;
    const text = this.texts.away(thing.away);
    this.text(text, (a.x + b.x) / 2, (a.y + b.y) / 2 - 8, '#35e0ff', 'center', '600 12px');
  }

  /** `spot` 是落点；`low` 是落点圈最低的地方，有时落点的名字写在圈下面 */
  private paintLabels(spot: Point | undefined, low: number | undefined) {
    const taken: Box[] = [];
    const c = this.context;
    const write = (
      value: string,
      x: number,
      y: number,
      color: string,
      force: boolean,
      gap = 13,
    ) => {
      c.font = canvasFont('11px');
      const wide = c.measureText(value).width;
      for (const left of [x + gap, x - gap - wide]) {
        const box: Box = [left, y - 7, left + wide, y + 7];
        const free = !taken.some((other) => crosses(box, other));
        if (!force && (!free || left < 0 || left + wide > this.view.width)) continue;
        taken.push(box);
        this.text(value, left, y, color);
        return;
      }
    };
    const rank = ({ thing }: Drawn) =>
      this.picked.has(thing!.id) || thing!.id === this.hovered
        ? 0
        : thing!.kind === 'gate'
          ? 1
          : thing!.kind === 'spawn'
            ? 2
            : 3;
    // 选中的先写，再写落点，其余的有空才写
    let waiting = !!spot;
    const writeLanding = () => {
      if (waiting && low === undefined)
        write(this.texts.landing, spot!.x, spot!.y, LANDING_COLOR, false);
      else if (waiting) {
        const y = Math.max(low!, spot!.y + SPAWN_DOT) + 10;
        this.label(this.texts.landingNear, spot!.x, y, LANDING_COLOR, '11px', taken, false);
      }
      waiting = false;
    };
    for (const item of [...this.drawn].sort((a, b) => rank(a) - rank(b) || a.order - b.order)) {
      if (rank(item)) writeLanding();
      const thing = item.thing!;
      const active = rank(item) === 0 && this.picked.size < 6;
      const name = active ? this.texts.thing(thing) : undefined;
      const text =
        thing.kind === 'gate'
          ? this.texts.gate(thing as Gate)
          : [name, this.rats.waves.get(thing.id)].filter(Boolean).join(' · ');
      if (!text) continue;
      const color = active
        ? '#ffffff'
        : thing.kind === 'spawn'
          ? WAVE_COLOR
          : KIND_LOOK[thing.kind].color;
      // 写在选中的圈外面，不盖住模型
      const gap = active ? this.ringOf(thing.id) + 4 : undefined;
      write(text, item.x, item.y, color, active, gap);
    }
    writeLanding();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.detach();
    this.zooming.dispose();
    this.container.removeEventListener('keydown', this.keyDown);
    this.canvas.remove();
  }
}
