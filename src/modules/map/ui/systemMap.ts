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
  depthIn,
  distance,
  dot,
  focalLength,
  length,
  lensOf,
  narrowOf,
  mayCross,
  orbitPath,
  scale,
  subtract,
  toCamera,
  toScreen,
  type Camera,
  type Vec3,
} from '@/shared/orbit/camera';
import { BLACK_HOLE, effectColor, starColor } from '../domain/stars';
import type { BodyKind, SystemBody } from '../domain/systemBodies';
import {
  loadPreloader,
  loadSimpleModels,
  type ModelQuality,
  type SimpleModels,
  type ShowKind,
  type ShowState,
  type SimplePart,
} from '@/modules/items';
import { beltRocks } from '../domain/beltRocks';
import type { GateBoards } from '../domain/gateBoards';
import { preloadOrder } from '../domain/preloadOrder';
import { BOARDS_FROM, PRESETS, SlowWatch } from '@/shared/quality/quality';
import { type SkyStar, type SkyView } from '../domain/sky';
import { sunShare } from '../domain/sunlight';
import { BODY_ICONS } from './bodyIcons';
import { KEY_PAN, KEY_TURN, mapKey } from '@/shared/orbit/keys';
import { attachMapPointer, DRAG_THRESHOLD, type ClickKeys } from '@/shared/orbit/pointer';
import { facingOf } from '../domain/facing';
import { exitPoint, gateTurn, nearestLine, type Box, type Spot } from '../domain/gateLines';
import {
  flatOnWay,
  journeyMs,
  planSlide,
  skyOnWay,
  type Slide,
  type SlidePose,
  slidePose,
  swing,
} from '../domain/journey';
import { NO_GATES, type CampLook, type GateLine, type GateView } from './gateView';
import { brightOf, dimmed, lineLook, PLAIN_LINE } from './lineLook';
import { canvasFont, whenMapFontsReady } from '@/shared/orbit/canvasFont';
import { MapZoom } from '@/shared/orbit/mapZoom';
import { preloadAllowed } from '@/shared/preload/preloadAllowed';
import { pointAt, pulseGlows, routePath, type RoutePath } from './routePulse';
import { SkyLayer } from './skyLayer';
import { drawFlare, FLARE_EDGE, flareLevel, openShare } from './starFlare';
import { METERS_PER_LIGHT_YEAR } from '@/core/sde/distance';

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

export interface ModelProgress {
  done: number;
  total: number;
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
  /** 点了连线、连线的名称或背景里的星系：选中它，不进去 */
  onLink?: (system: number, keys: ClickKeys) => void;
  /** 双击了连线、连线的名称或背景里的星系：进去 */
  onEnter?: (system: number) => void;
  /** 右键单击连线或背景里的星系，或长按它的名称 */
  onLinkMenu?: (system: number, page: { x: number; y: number }) => void;
  /** 画布上有按下动作 */
  onPress?: () => void;
  /** 视角绕竖轴转了多少度；0 是北朝上 */
  onTurn?: (degrees: number) => void;
  /** 缩小到头后还在继续缩小：0 到 1，1 是该出去了；离开这一头时是 undefined */
  onEdge?: (share: number | undefined) => void;
  /** 要显示星门的牌子了：去取数据，用 setBoards 给 */
  onBoards?: () => void;
  /** 还只能画图标的模型：一共几个，好了几个；都好了是 undefined */
  onLoading?: (progress: ModelProgress | undefined) => void;
  /** 按钮放的特效放到哪一步 */
  onShow?: (id: number, state: ShowState | undefined) => void;
  /** 画得太慢，该换低一档的画质 */
  onSlow?: () => void;
}

type Angle = Pick<Camera, 'yaw' | 'pitch' | 'flat'>;

/** 正在移到另一个星系。实体、镜头出发时就换成目标的，这里只管画的时候挪开多少 */
interface Journey {
  slide: Slide;
  from: Vec3;
  to: Vec3;
  /** 同一段路在星图平面布局上的两头 */
  flat: readonly [Spot, Spot];
  start: number;
  ms: number;
  /** 出发时的画面，没有背景；`soft`：后面两边是虚的，滑开时不露出画面的边 */
  ghost: { full: HTMLCanvasElement; soft: HTMLCanvasElement };
  color: string;
  done: () => void;
}

interface Drawn {
  body: SystemBody;
  x: number;
  y: number;
  /** 图标或球体的半径（像素） */
  size: number;
  /** 换算大小用的深度：1 米对应 focal / depth 个像素 */
  depth: number;
  /** 离镜头多深，决定谁盖住谁 */
  order: number;
  /** 叠在这一处的全部实体，第一个是自己 */
  members: SystemBody[];
  /** 其中排在最后的几颗卫星不画图标 */
  folded: number;
}

/** 画在画面上的一条连线 */
interface Traced {
  line: GateLine;
  from: Spot;
  end: Spot;
}

/** 画面上的一条亮光路线 */
interface Light {
  path: RoutePath;
  segments: {
    shown: boolean;
    color: string;
    /** 虚线从哪一点开始数 */
    dashFrom?: Spot;
  }[];
}

/** 和星图一样 */
const BACKGROUND = '#0b0f16';
const PICK_RADIUS = 12;
const MOON_ORBIT_MIN = 14;
/** 最近能靠到多近：星门只有几公里大 */
const MIN_DISTANCE = 1e4;
/** 半径超过这么多像素就不画图标，画成球 */
const BODY_FROM = 7;
/** 空间站和星门、小行星带换成模型的大小：再小就又暗又看不清，图标更好认 */
const MODEL_FROM = 20;
const BELT_FROM = 40;
/** 靠近时停在半径几倍的地方：窗口 700 像素高时，模型的半径约 220 像素 */
const CLOSE = 5;
/** 看按钮放的特效时，镜头离特效伸到的地方几倍远 */
const REACH_AWAY = 2;
/** 拉到最近是半径的几倍，再近会钻进模型里 */
const CLOSEST = 1.2;
/** 刚打开时的仰角：再高就越过了别的星系，背景里几乎没有 */
const DEFAULT_PITCH = 0.4;
const FLY_MS = 450;
/** 过渡开始时整个星系缩成星图上圆的大小（半径，像素），画在比它大一点的圆里 */
const SEED = 12;
const SEED_CLIP = 15;
/** 跳跃、跳桥从恒星出发的虚线 */
const HOP_DASH = [10, 6] as const;
/** 连线画到画布外多远 */
const OVERSHOOT = 20;
/** 堵门：加粗多长，标记离星门多远，对面的标记离画布边多远 */
const CAMP = { long: 60, mark: 22, inset: 40, size: 7 };
const LIGHT_WIDTH = 3;
const FADE_MS = 200;
/** 滑出去的画面，后面两边虚化多宽：占画面的几成 */
const SOFT = 0.4;
/** 实体还没到时当作多大：一般星系的最远处（米） */
const USUAL_EXTENT = 4e12;
/** 指着的、要去的背景星系多大 */
const POINTED = 3.5;
/** 触屏上连线名称的点按范围至少多高 */
const TAP_HEIGHT = 36;

export interface BodyNote {
  text: string;
  /** 已经染好颜色的图标，画在文字前面 */
  marks: readonly HTMLCanvasElement[];
}
/** 说明里图标的边长和间隔、比名称低多少（像素） */
export const NOTE_MARK = 12;
const NOTE_GAP = 2;
const NOTE_LINE = 14;
const NOTE_COLOR = '#8d9ab0';

/** 连线名称在 written 里的编号，实体都大于 0 */
const LINK_NAME = 0;

/**
 * 有会动的东西时，隔多久重画一次（毫秒）。比两帧（33 毫秒）短一点：
 * 正好 33 时会错过那一帧，60 赫兹的屏幕上只剩每秒 20 次
 */
const TICK_MS = 26;
/** 最多几个模型有灯光、粒子和动画：实体隔得很远，几乎不会同时有更多靠得这么近 */
const MOST_ALIVE = 2;
/** 星门的牌子：多大才显示（半径，像素；和 items 预览共用 BOARDS_FROM），隔多久问一次新的数据，靠近时停在半径几倍的地方才看得清 */
const BOARDS = { from: BOARDS_FROM, every: 5 * 60_000, close: 2.6 };

/** 停留这么久才在后台下载（毫秒）：快速滚过、路过时不下 */
const PRELOAD_AFTER = 1000;

const rgba = (hex: string, alpha: number) => {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};
/** 从 a 往 b 走这么多像素；b 更近时就是 b */
const along = (a: Spot, b: Spot, pixels: number): Spot => {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const k = long ? Math.min(1, pixels / long) : 0;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
};

/** 同一座星门出去的同一条线；另一个星系里通往同一处的不算 */
const lineOf = ({ gate, key }: GateLine) => `${gate ?? 0} ${key}`;
/** 和 `to` 差不到半圈的同一个方位，好从近的那一边转过去 */
const nearTurn = (yaw: number, to: number) =>
  to + Math.atan2(Math.sin(yaw - to), Math.cos(yaw - to));
const mixAngle = (from: Angle, to: Angle, k: number): Angle => ({
  yaw: from.yaw + (to.yaw - from.yaw) * k,
  pitch: from.pitch + (to.pitch - from.pitch) * k,
  flat: (from.flat ?? 0) + ((to.flat ?? 0) - (from.flat ?? 0)) * k,
});

/** 还不知道是哪种恒星 */
const UNKNOWN_STAR: Drawn = {
  body: { id: 0, kind: 'star', name: '', typeID: 0, typeName: '', position: [0, 0, 0] },
  x: 0,
  y: 0,
  size: 0,
  depth: 1,
  order: 1,
  members: [],
  folded: 0,
};

export class SystemMap {
  private canvas = document.createElement('canvas');
  private context = this.canvas.getContext('2d')!;
  private icons = new Map<BodyKind, HTMLImageElement>();
  private camera: Camera = {
    target: [0, 0, 0],
    yaw: 0,
    pitch: DEFAULT_PITCH,
    distance: 1e13,
    flat: 0,
  };
  /** 2d：从正上方看，正交，北朝上，不能旋转 */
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
  private notes: ReadonlyMap<number, BodyNote> = new Map();
  private selected?: number;
  private hovered?: number;
  /** 画面上写出来的名称和位置 */
  private written: { id: number; text: string; box: Box }[] = [];
  private reference?: number;
  private measured = '';
  private frame = 0;
  /** 整张图要重画，不只是路线上的亮光 */
  private stale = false;
  private onScreen = true;
  /** 模型在动时下一次重画；这一次重画是不是它要的 */
  private ticking?: ReturnType<typeof setTimeout>;
  private ticked = false;
  private playing = false;
  private visibility?: IntersectionObserver;

  // 星门连线
  private gates: GateView = NO_GATES;
  private colored = false;
  private traced: Traced[] = [];
  /** 写出名称的连线：鼠标指着的，或手指点过的 */
  private tag?: { key: string; at: Spot; touch: boolean; box?: Box };
  /** 背景里的其他星系，和现在在哪个里面 */
  private sky = new SkyLayer();
  private here?: SkyStar;
  /** 写出名称的背景星系：鼠标指着的，或手指点过的 */
  private pointed?: { id: number; touch: boolean; box?: Box };
  /** 选中的别的星系 */
  private chosen?: number;
  /** 刚换了 2D、3D：每条连线原来指向哪里，从什么时候开始转 */
  private veer?: { from: ReadonlyMap<string, Vec3>; start: number };
  /** 亮光从什么时候起渐显 */
  private lightFrom = 0;
  private lights: Light[] = [];
  /** 亮光单独一块画布，每帧只擦掉重画用过的那一块 */
  private glow?: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; box?: Box };
  /** 低精度模型；第一次要画或选中一个实体的时候才加载 */
  private models?: SimpleModels;
  private modelsAsked = false;
  /** 画模型的程序还在下载 */
  private opening = false;
  /** 画着图标等模型的实体，和刚换上、正在渐显的（从什么时候起） */
  private readonly pending = new Set<number>();
  private readonly appearing = new Map<number, number>();
  /** 上次通知的加载进度 */
  private told = '';
  /** 第几次加载模型：暂停以后才到的不要了 */
  private asking = 0;
  private quality: ModelQuality = PRESETS.medium;
  /** 画得慢时要不要换低一档 */
  private measuring = false;
  private slow = new SlowWatch();
  private boards: ReadonlyMap<number, GateBoards> = new Map();
  /** 上次要牌子的数据是什么时候 */
  private boardsAsked = -Infinity;
  /** 画面上最大的那几个 */
  private alive: ReadonlySet<number> = new Set();
  private rocks = new Map<number, SimplePart[]>();
  /** 被行星、卫星挡住恒星后，直射光剩下几成；天体不会动，各算一次 */
  private shares = new Map<number, number>();
  private flight?: { from: Camera; to: Camera; start: number; ms?: number };
  /** 正在进出：e 从 0（星图）到 1（星系里面）；out 是出去时原来的相机 */
  private cross?: { e: number; angle: Angle; out?: Camera };
  /** 正在移到另一个星系 */
  private journey?: Journey;
  /** 正在滑进来的画多浓 */
  private shown = 1;
  /** 背景里的星系画不画；不画时换星系仍然要用到它们的位置 */
  private skyShown = true;
  /** 正在留下出发时的画面：不要背景 */
  private bare = false;
  private paused = false;
  /** 实体还没到：先画出恒星 */
  private waiting = false;
  /** 实体到齐了 */
  private arrived = false;
  /** 停下等着的或正在进行的后台下载 */
  private stopPreload?: () => void;
  /** 后台下载在等正在看的东西下完 */
  private resting: (() => void)[] = [];
  private pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private touch = false;
  /** 用户动过视角之后，数据陆续到达时不再自动移动 */
  touched = false;
  /** 焦点锁在某个实体上：双指也朝它缩放，直到平移或回到整个星系 */
  private locked = false;
  /** 模型还没准备好时按了特效按钮 */
  private pressed?: { id: number; kind: ShowKind };
  private motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  private readonly zooming = new MapZoom({
    room: () => ({
      nearer: Math.max(0, Math.log(this.camera.distance / this.closest())),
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
    container.style.touchAction = 'none';
    container.style.overscrollBehavior = 'none';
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
    this.motion?.addEventListener?.('change', this.motionChanged);
    if (typeof IntersectionObserver === 'function') {
      this.visibility = new IntersectionObserver(([entry]) => {
        this.onScreen = entry?.isIntersecting ?? true;
        if (this.onScreen) this.wake();
      });
      this.visibility.observe(container);
    }
    document.addEventListener('visibilitychange', this.wake);
    this.resize();
  }

  private motionChanged = () => {
    this.models?.setQuality(this.effective);
    this.requestDraw();
  };

  /** 又看得见了：停着的模型接着动 */
  private wake = () => {
    if (document.hidden) this.endPreload();
    else if (!this.stopPreload) this.preloadLater();
    if (document.hidden || !this.onScreen) this.slow.drop();
    else if (this.models) this.requestDraw();
    else this.schedule();
  };

  private attach() {
    this.detach = attachMapPointer(this.canvas, {
      press: () => this.events.onPress?.(),
      click: (x, y, keys) => {
        const item = this.pick(x, y);
        const { line, star } = this.systemUnder(x, y, item);
        // 手指没法悬停：点了才写出名称
        if (this.touch && !this.tappedName(x, y)) {
          this.setTag(line && { key: line.key, at: [x, y], touch: true });
          this.point(star?.id, true);
        }
        const system = line?.system ?? star?.id;
        if (system) return this.events.onLink?.(system, keys);
        if (!item) return this.events.onPick(undefined);
        // 手指没法悬停：点按展开，再点其中一行
        if (this.touch && item.members.length > 1) this.openStack(item);
        else this.events.onPick(item.body.id);
      },
      doubleClick: (x, y, keys) => {
        const item = this.pick(x, y);
        const { line, star } = this.systemUnder(x, y, item);
        const system = line?.system ?? star?.id;
        // 按着 Ctrl 是在设目的地，不进去
        if (system) return keys.ctrl ? undefined : this.events.onEnter?.(system);
        const id = item?.body.id;
        if (!id) return;
        if (this.mode === '2d') this.focus(id);
        else this.center(id);
      },
      menu: (x, y, page) => {
        const item = this.pick(x, y);
        const { line, star } = this.systemUnder(x, y, item);
        const system = line?.system ?? star?.id;
        if (system) this.events.onLinkMenu?.(system, page);
        else this.events.onMenu(item?.body.id, page);
      },
    });
  }

  // ---------- 数据 ----------

  /** 换数据，视角不变；`waiting`：还在取，一个都没有时先只画恒星 */
  setBodies(bodies: SystemBody[], waiting = false) {
    this.bodies = bodies;
    this.waiting = waiting && !bodies.length;
    this.arrived = !waiting;
    this.byID = new Map(bodies.map((body) => [body.id, body]));
    this.boardsAsked = -Infinity;
    if (!waiting || !bodies.length) this.models?.keepShows((id) => this.byID.has(id));
    this.orbits.clear();
    this.shares.clear();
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
    this.preloadLater();
    this.requestDraw();
  }

  /** 星门连线和路线；`colored`：普通的连线用星图的颜色 */
  setGates(gates: GateView, colored: boolean) {
    const turned = gates.onward !== this.gates.onward;
    // 换了 2D、3D：同一条线从原来的方向转到新的方向
    const from = new Map(this.gates.lines.map((line) => [lineOf(line), this.farOf(line)]));
    const moved = gates.lines.some((line) => {
      const was = from.get(lineOf(line));
      return was && distance(was, line.far) > 1 && distance(was, line.far) > length(was) * 1e-6;
    });
    const quiet = this.paused || this.journey || !this.drawn.length || this.motion?.matches;
    if (quiet) this.veer = undefined;
    else if (moved) this.veer = { from, start: performance.now() };
    this.gates = gates;
    if (turned) this.preloadLater();
    this.colored = colored;
    this.requestDraw();
  }

  /** 背景里的星系；`here`：现在在哪个里面，它没有真实位置时背景是空的；`shown`：画不画 */
  setSky(stars: readonly SkyStar[], here: number | undefined, shown = true) {
    this.sky.setStars(stars);
    this.skyShown = shown;
    this.here = this.sky.star(here);
    this.point(undefined);
    this.requestDraw();
  }

  /** 星门 → 牌子上放什么 */
  setBoards(boards: ReadonlyMap<number, GateBoards>) {
    this.boards = boards;
    this.requestDraw();
  }

  /** 选中的别的星系：圈出它，写出名称，通往它的连线亮着 */
  setChosen(system: number | undefined) {
    if (system === this.chosen) return;
    this.chosen = system;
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

  /** 写在名称下面的一行，例如空间站里有几个代理人；名称不显示时它也不显示 */
  setNotes(notes: ReadonlyMap<number, BodyNote>) {
    this.notes = notes;
    this.requestDraw();
  }

  setHidden(kinds: ReadonlySet<BodyKind>, labels: boolean) {
    const same = kinds.size === this.hidden.size && [...kinds].every((k) => this.hidden.has(k));
    this.hidden = kinds;
    if (!same) this.preloadLater();
    this.labels = labels;
    this.requestDraw();
  }

  /** 模型的画质；`measuring`：画得慢时通知 onSlow */
  setQuality(quality: ModelQuality, measuring: boolean) {
    const { detail } = this.quality;
    this.quality = quality;
    if (detail !== quality.detail) this.preloadLater();
    this.measuring = measuring;
    this.slow = new SlowWatch();
    this.models?.setQuality(this.effective);
    this.requestDraw();
  }

  /** 系统设了减少动态效果时没有动画 */
  private get effective(): ModelQuality {
    return this.motion?.matches ? { ...this.quality, motion: false } : this.quality;
  }

  // ---------- 相机 ----------

  private extent(): number {
    if (!this.bodies.length) return USUAL_EXTENT;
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
    return this.mode === '2d'
      ? { yaw: 0, pitch: Math.PI / 2, flat: 1 }
      : { yaw: 0, pitch: DEFAULT_PITCH, flat: 0 };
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
    const { yaw, pitch, flat } = this.flight?.to ?? this.camera;
    return { yaw, pitch, flat };
  }

  /** 开始进去。`angle`：星图 3D 现在的方向 */
  enter(angle: Angle = this.level) {
    this.beginCross({ e: 0, angle: this.mode === '2d' ? this.level : { ...angle, flat: 0 } });
  }

  /** 开始出去 */
  exit() {
    this.land();
    this.beginCross({ e: 1, angle: this.angle, out: this.camera });
  }

  // ---------- 换星系 ----------

  /**
   * 从现在的画面移到另一个星系：马上调用 `swap` 换成目标的数据，没到的到了再画，不用等。
   * 只是画的时候挪开，途中缩放、转动、选中都和平时一样。两头有一个没有真实位置时返回 undefined，什么都不做
   */
  travel(id: number, swap: () => void): Promise<void> | undefined {
    const to = this.sky.star(id);
    const from = this.here;
    if (!to || !from || this.cross || this.paused || this.motion?.matches) return undefined;
    const before = this.journey;
    const now = performance.now();
    // 途中改去别处：从现在经过的地方算起
    const { at, flat } = before ? this.passing(before, now) : from;
    const slide = this.slideTo({ at, flat }, to, before) ?? this.slideTo(from, to, before);
    if (!slide) return undefined;
    this.closeStack();
    const full = this.keepPicture();
    const ghost = { full, soft: this.softened(full, slide.out) };
    before?.done();
    const { turning } = this;
    this.land();
    this.hovered = undefined;
    this.locked = false;
    return new Promise((done) => {
      const ms = journeyMs(distance(at, to.at));
      const { color } = to;
      this.journey = {
        ...{ slide, from: at, to: to.at, flat: [flat, to.flat], start: now, ms },
        ...{ ghost, color, done },
      };
      swap();
      this.camera = { ...this.camera, target: [0, 0, 0], distance: this.openDistance() };
      if (turning) this.flyTo({ ...this.camera, ...turning });
      this.requestDraw();
    });
  }

  /** 正在转到哪个角度 */
  private get turning(): Angle | undefined {
    if (!this.flight) return undefined;
    const { yaw, pitch, flat } = this.flight.to;
    return { yaw, pitch, flat };
  }

  /** 朝目标的真实方向滑：3D 是它在背景里的方向，2D 是星图平面布局里的方向。同一处没有方向 */
  private slideTo(
    from: Pick<SkyStar, 'at' | 'flat'>,
    to: SkyStar,
    before: Journey | undefined,
  ): Slide | undefined {
    const flat: Spot = [to.flat[0] - from.flat[0], from.flat[1] - to.flat[1]];
    if (this.camera.flat) return planSlide(flat, this.view);
    const { right, up } = cameraAxes(this.camera);
    const way = subtract(to.at, from.at);
    const toward: Spot = [dot(way, right), -dot(way, up)];
    const level = Math.hypot(...toward) > length(way) * 1e-3;
    const { width, height } = this.view;
    const spot = before || !this.skyLevel ? undefined : this.sky.spot(to.id);
    const seen = spot && ([spot[0] - width / 2, spot[1] - height / 2] as const);
    return planSlide(level ? toward : flat, this.view, seen);
  }

  /** 现在的画面，不带背景 */
  private keepPicture(): HTMLCanvasElement {
    this.bare = true;
    this.draw();
    this.bare = false;
    const ghost = document.createElement('canvas');
    ghost.width = this.canvas.width;
    ghost.height = this.canvas.height;
    ghost.getContext('2d')!.drawImage(this.canvas, 0, 0);
    return ghost;
  }

  /** 滑开时落在后面的那两边渐隐 */
  private softened(full: HTMLCanvasElement, [dx, dy]: Spot): HTMLCanvasElement {
    const { width, height } = full;
    const soft = document.createElement('canvas');
    soft.width = width;
    soft.height = height;
    const c = soft.getContext('2d')!;
    c.drawImage(full, 0, 0);
    c.globalCompositeOperation = 'destination-out';
    for (const [ax, ay, bx, by] of [
      [dx > 0 ? 0 : width, 0, dx > 0 ? width * SOFT : width * (1 - SOFT), 0],
      [0, dy > 0 ? 0 : height, 0, dy > 0 ? height * SOFT : height * (1 - SOFT)],
    ] as const) {
      const fade = c.createLinearGradient(ax, ay, bx, by);
      fade.addColorStop(0, '#000000');
      fade.addColorStop(1, '#00000000');
      c.fillStyle = fade;
      c.fillRect(0, 0, width, height);
    }
    return soft;
  }

  private passing({ from, to, flat, start, ms }: Journey, now: number) {
    const t = (now - start) / ms;
    return { ...skyOnWay(from, to, t), flat: flatOnWay(...flat, t) };
  }

  /** 到了就结束；没到，这一帧挪到哪里 */
  private stepJourney(): SlidePose | undefined {
    const { journey } = this;
    if (!journey) return undefined;
    const t = (performance.now() - journey.start) / journey.ms;
    if (t < 1) return slidePose(journey.slide, t);
    this.endJourney();
    return undefined;
  }

  /** 目标的恒星挪到画面上的这一点，远近差一点 */
  private slid({ at, zoom }: SlidePose['next']): Camera {
    const away = { ...this.camera, distance: this.camera.distance * zoom };
    const { right, up } = cameraAxes(away);
    const k = away.distance / focalLength(this.view);
    const shift = add(scale(right, at[0] * k), scale(up, -at[1] * k));
    return { ...away, target: subtract(away.target, shift) };
  }

  /** 出发时的画面滑出去；目标还没显出来的时候，它是一个亮着的圆点 */
  private drawGhost({ old, next }: SlidePose) {
    const { ghost, slide, color } = this.journey!;
    const { width, height } = this.view;
    const c = this.context;
    if (old.level) {
      const [wide, high] = [width * old.scale, height * old.scale];
      const [left, top] = [(width - wide) / 2 + old.at[0], (height - high) / 2 + old.at[1]];
      c.globalAlpha = old.level;
      c.drawImage(ghost.soft, left, top, wide, high);
      if (old.soft < 1) {
        c.globalAlpha = old.level * (1 - old.soft);
        c.drawImage(ghost.full, left, top, wide, high);
      }
    }
    if (slide.dot && next.level < 1) {
      c.globalAlpha = 1 - next.level;
      c.fillStyle = color;
      c.beginPath();
      c.arc(width / 2 + next.at[0], height / 2 + next.at[1], POINTED, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  private endJourney() {
    const { journey } = this;
    if (!journey) return;
    this.journey = undefined;
    journey.done();
    this.requestDraw();
  }

  private beginCross(cross: NonNullable<SystemMap['cross']>) {
    this.endJourney();
    this.closeStack();
    this.land();
    this.stopTicking();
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
    this.lightFrom = performance.now();
    this.camera = this.crossCamera({ ...cross, e: 1 });
    this.canvas.style.opacity = '';
    // 过渡中换了 2D、3D
    if (this.camera.flat !== this.level.flat) {
      this.camera = { ...this.camera, ...this.level };
    }
    this.requestDraw();
  }

  /** 实体到了：对准整个星系，角度不变。什么都还没画时直接到位 */
  open() {
    const { turning } = this;
    const to: Camera = { ...this.camera, target: [0, 0, 0], distance: this.openDistance() };
    this.locked = false;
    if (this.journey || !this.drawn.length) {
      this.flight = undefined;
      this.camera = to;
    }
    this.flyTo({ ...to, ...turning });
  }

  /** 从远处靠近到刚打开时的远近；`from` 是那时距离的几倍 */
  approach(ms: number, from: number) {
    this.endJourney();
    this.land();
    this.locked = false;
    const angle = this.mode === '2d' ? this.level : this.angle;
    const to: Camera = { target: [0, 0, 0], ...angle, distance: this.openDistance() };
    const start = { ...to, distance: to.distance * from };
    this.camera = this.motion?.matches ? to : start;
    if (!this.motion?.matches) this.flight = { from: start, to, start: performance.now(), ms };
    this.requestDraw();
  }

  /** 不再重画，放掉画布和模型占的显存 */
  pause() {
    this.endCross();
    this.endJourney();
    this.paused = true;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopTicking();
    this.endPreload();
    this.land();
    this.pointers.clear();
    this.canvas.width = this.canvas.height = 1;
    this.sky.release();
    if (this.glow) {
      this.glow.canvas.width = this.glow.canvas.height = 1;
      this.glow.box = undefined;
    }
    this.veer = undefined;
    this.models?.dispose();
    this.models = undefined;
    this.modelsAsked = false;
    this.opening = false;
    this.pending.clear();
    this.appearing.clear();
    this.tell();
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
    this.preloadLater();
    this.resize();
  }

  /** 转回北朝上，俯仰和远近不变 */
  faceNorth() {
    this.flyTo({ ...this.camera, yaw: 0 });
  }

  /** 转到正上方，北朝上，焦点和远近不变 */
  lookDown() {
    this.flyTo({ ...this.camera, yaw: 0, pitch: Math.PI / 2 });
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
      const signs = close && body.kind === 'gate' && this.mode === '3d' && this.quality.boards;
      const away = radius * (signs ? BOARDS.close : CLOSE);
      this.flyTo({ ...this.camera, ...angle, target: body.position, distance: away });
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

  /** 按了某个实体的特效按钮。离得太远看不见时移过去，`reach` 是特效伸到多远 */
  press(id: number, kind: ShowKind, reach: number, on: boolean) {
    const body = this.byID.get(id);
    if (!body) return;
    if (this.models) this.models.press(id, kind);
    else {
      // 模型还没准备好，好了再放
      this.pressed = { id, kind };
      this.events.onShow?.(id, 'loading');
      this.loadModels();
      // 早就试过，这台设备画不了
      if (!this.opening) this.dropPressed();
    }
    const away = Math.max(reach * REACH_AWAY, (body.model?.radius ?? 0) * CLOSE);
    const near = distance(this.camera.target, body.position) < reach;
    if (!on || (near && this.camera.distance < away * 2)) return;
    this.locked = true;
    this.flyTo({ ...this.camera, target: body.position, distance: away });
  }

  /** 移动途中又有操作：直接到位，焦点才不会停在半路 */
  private land() {
    this.zooming.stop();
    this.finishFlight();
  }

  private finishFlight() {
    const { flight } = this;
    this.flight = undefined;
    if (!flight) return;
    const { from, to } = flight;
    // 只是在转角度：停在转到的地方，不跳
    const turning =
      from.distance === to.distance &&
      from.flat === to.flat &&
      from.target.every((value, i) => value === to.target[i]);
    if (!turning) this.camera = to;
  }

  /** 朝焦点缩放 */
  private scaleDistance(factor: number) {
    this.closeStack();
    this.camera = { ...this.camera, distance: this.limit(this.camera.distance * factor) };
    this.requestDraw();
  }

  /** 画面中心是模型时能一直靠到它跟前：小的星门只有几公里 */
  private closest(): number {
    const { target } = this.camera;
    const center =
      this.models && this.bodies.find(({ position }) => distance(position, target) < 1);
    const isModel = center && (center.kind === 'station' || center.kind === 'gate');
    return isModel && this.partsOf(center).length ? center.model!.radius * CLOSEST : MIN_DISTANCE;
  }

  private limit(value: number): number {
    return Math.min(Math.max(value, this.closest()), this.farthest());
  }

  private flyTo(to: Camera) {
    // 进出途中不接受别的移动
    if (this.cross) return;
    this.closeStack();
    this.zooming.stop();
    this.zooming.release();
    if (this.motion?.matches || (!this.drawn.length && !this.journey)) {
      this.flight = undefined;
      this.camera = to;
    } else {
      // 从近的那一边转过去
      const yaw = nearTurn(this.camera.yaw, to.yaw);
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
      ...mixAngle(from, to, k),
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

  /** 视角要变了：收起重叠列表和连线的名称 */
  private closeStack() {
    this.tag = this.pointed = undefined;
    this.events.onStack?.(undefined, true);
  }

  // ---------- 指着连线 ----------

  private setTag(tag: SystemMap['tag']) {
    if (tag?.key === this.tag?.key) return;
    this.tag = tag;
    this.requestDraw();
  }

  private lineUnder(x: number, y: number): GateLine | undefined {
    return this.traced[nearestLine([x, y], this.traced) ?? -1]?.line;
  }

  // ---------- 指着背景里的星系 ----------

  private point(id: number | undefined, touch = false) {
    if (id === this.pointed?.id) return;
    this.pointed = id ? { id, touch } : undefined;
    this.requestDraw();
  }

  /** 指着哪颗星；实体、连线和写出来的文字优先，盖着的不算 */
  private starUnder(x: number, y: number): SkyStar | undefined {
    if (!this.here || !this.skyLevel || this.cross) return undefined;
    const { pointed } = this;
    const over = ([left, top, right, bottom]: Box) =>
      x >= left && x <= right && y >= top && y <= bottom;
    if (pointed?.touch && pointed.box && over(pointed.box)) return this.sky.star(pointed.id);
    if (this.written.some(({ id, box }) => id !== LINK_NAME && over(box))) return undefined;
    return this.sky.pick(x, y, this.touch);
  }

  /** 点在哪个别的星系上：连线的名称最先，再是实体，再是连线，最后是背景里的星系 */
  private systemUnder(
    x: number,
    y: number,
    item: Drawn | undefined,
  ): { line?: GateLine; star?: SkyStar } {
    const line = this.tappedName(x, y) ?? (item ? undefined : this.lineUnder(x, y));
    return line || item ? { line } : { star: this.starUnder(x, y) };
  }

  /** 手指点过连线以后写出来的名称 */
  private tappedName(x: number, y: number): GateLine | undefined {
    const { tag } = this;
    if (!tag?.touch || !tag.box) return undefined;
    const [left, top, right, bottom] = tag.box;
    const more = Math.max(0, TAP_HEIGHT - (bottom - top)) / 2;
    const hit = x >= left - 8 && x <= right + 8 && y >= top - more && y <= bottom + more;
    return hit ? this.traced.find(({ line }) => line.key === tag.key)?.line : undefined;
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
    this.events.onStack?.(undefined, true);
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
        this.requestDraw();
      }
      const line = item ? undefined : this.lineUnder(now.x, now.y);
      this.setTag(line && { key: line.key, at: [now.x, now.y], touch: false });
      const star = item || line ? undefined : this.starUnder(now.x, now.y);
      this.point(star?.id);
      this.canvas.style.cursor = id || line || star ? 'pointer' : 'grab';
      return;
    }
    const [dx, dy] = [now.x - before.x, now.y - before.y];
    this.moved += Math.hypot(dx, dy);
    if (this.moved > DRAG_THRESHOLD) this.tag = this.pointed = undefined;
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
    if (event.pointerType !== 'touch') {
      this.events.onStack?.(undefined);
      this.tag = this.pointed = undefined;
    }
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
    if (this.glow) this.sizeGlow();
    if (before.width <= 1) this.camera = { ...this.camera, distance: this.openDistance() };
    this.requestDraw();
  }

  requestDraw() {
    this.ticked = false;
    this.stale = true;
    this.schedule();
  }

  private schedule() {
    if (this.frame || this.paused || this.cross || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.stale) {
        const { ticked } = this;
        this.stale = this.ticked = false;
        const from = performance.now();
        this.stepFlight();
        this.zooming.step();
        this.zooming.check();
        this.draw();
        // 有的下载被取消了，不会来通知
        this.rest();
        this.tell();
        if (ticked) this.measure();
        else this.slow.drop();
        this.plan(from);
      }
      if (this.drawLight()) this.schedule();
    });
  }

  // ---------- 会动的模型 ----------

  private stopTicking() {
    clearTimeout(this.ticking);
    this.ticking = undefined;
    this.playing = false;
    this.slow.drop();
  }

  /** 画面里有会动的：过一会儿再画。看不见时停在这一刻，回来时由 wake 接着画 */
  private plan(from: number) {
    clearTimeout(this.ticking);
    this.ticking = undefined;
    const moving = !!this.models?.moving && this.onScreen && !document.hidden;
    if (moving && !this.playing) this.slow.restart();
    this.playing = moving;
    if (!moving || this.paused || this.cross || this.disposed) return;
    this.ticking = setTimeout(
      () => {
        this.ticking = undefined;
        // 同一帧里还有别的原因要画时不量
        this.ticked = !this.stale;
        this.stale = true;
        this.schedule();
      },
      Math.max(0, TICK_MS - (performance.now() - from)),
    );
  }

  private askBoards() {
    const now = performance.now();
    if (now - this.boardsAsked < BOARDS.every) return;
    this.boardsAsked = now;
    this.events.onBoards?.();
  }

  /** 下一帧隔多久才来：把显卡用的时间也算进去 */
  private measure() {
    if (!this.measuring) return;
    const from = performance.now();
    const watch = this.slow;
    requestAnimationFrame(() => {
      if (watch !== this.slow || !this.playing || document.hidden) return;
      if (watch.add(performance.now() - from)) {
        this.measuring = false;
        this.events.onSlow?.();
      }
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

  /** 模型加载到哪里了，变了才通知 */
  private tell() {
    const total = this.opening ? this.pending.size : 0;
    const progress = this.models?.progress ?? (total ? { done: 0, total } : undefined);
    const now = progress ? `${progress.done}/${progress.total}` : '';
    if (now === this.told) return;
    this.told = now;
    this.events.onLoading?.(progress);
  }

  private draw() {
    const { camera } = this;
    const step = this.stepJourney();
    if (step) this.camera = this.slid(step.next);
    this.paint(step);
    if (!step) return;
    this.camera = camera;
    if (!this.bare) this.requestDraw();
  }

  private paint(step: SlidePose | undefined) {
    const c = this.context;
    const { width, height } = this.view;
    const { cross, bare } = this;
    if (cross) {
      this.camera = this.crossCamera(cross);
      this.canvas.style.opacity = String(Math.min(1, cross.e / 0.1));
      c.clearRect(0, 0, width, height);
      this.clipCross(cross.e);
    }
    if (bare) c.clearRect(0, 0, width, height);
    else {
      c.fillStyle = BACKGROUND;
      c.fillRect(0, 0, width, height);
      this.drawSky();
    }
    if (step) this.drawGhost(step);
    const project = toCamera(this.camera);
    const focal = focalLength(this.view);
    const near = this.camera.distance * 1e-4;

    const orderOf = depthIn(this.camera);
    const placed = new Map<number, Drawn>();
    for (const body of this.bodies) {
      const p = project(body.position);
      const order = orderOf(body.position);
      if (p[2] < near || this.within(body, p, order)) continue;
      const [x, y] = toScreen(p, this.view);
      const actual = ((body.model?.radius ?? body.radius ?? 0) * focal) / p[2];
      placed.set(body.id, {
        body,
        x,
        y,
        size: actual,
        depth: p[2],
        order,
        members: [body],
        folded: 0,
      });
    }
    /** 拉远以后图标会互相盖住的卫星：收进行星里。行星没画出来时照常 */
    const folded = ({ id, kind, parentID }: SystemBody): boolean => {
      if (kind !== 'moon' || id === this.selected || id === this.reference) return false;
      const planet = placed.get(parentID ?? 0);
      if (!planet || this.hidden.has('planet')) return false;
      return ((this.gaps.get(planet.body.id) ?? 0) * focal) / planet.depth < ICON_SIZE;
    };

    const level = (this.shown = step?.next.level ?? 1);
    c.globalAlpha = level;
    c.lineWidth = 1;
    for (const [id, points] of level ? this.orbits : []) {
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
          ? PLAIN_LINE
          : 'rgba(150, 165, 190, 0.22)';
      this.path(points, project);
    }

    c.globalAlpha = 1;
    // 过渡中连线一直画到画面外，不受中间的圆限制
    if (cross) c.restore();
    this.drawGates(project, near);
    if (cross) this.clipCross(cross.e);

    const seen = [...placed.values()].filter(({ body, x, y, size }) => {
      if (!level) return false;
      const chosen = body.id === this.selected || body.id === this.reference;
      if (this.hidden.has(body.kind) && !chosen) return false;
      const edge = size + (body.kind === 'star' ? FLARE_EDGE : 40);
      return x > -edge && x < width + edge && y > -edge && y < height + edge;
    });
    const stacks = stackBodies(seen, this.selected, ({ body }) => folded(body));
    this.drawn = stacks.map((group) => {
      const lead = group[0]!;
      lead.folded = group.filter(({ body }) => folded(body)).length;
      lead.members = group.map(({ body }) => body);
      return lead;
    });
    this.drawn.sort((a, b) => b.order - a.order);
    this.models?.begin();
    this.alive = new Set(
      this.drawn
        .filter(({ body: { kind } }) => kind === 'station' || kind === 'gate')
        .sort((a, b) => b.size - a.size)
        .slice(0, MOST_ALIVE)
        .map(({ body }) => body.id),
    );
    c.globalAlpha = level;
    for (const item of this.drawn) {
      this.drawBehind(item);
      this.drawBody(item);
    }
    if (this.waiting) this.drawUnknown(project([0, 0, 0]), near);
    if (cross) {
      c.globalAlpha = 1;
      return c.restore();
    }
    if (level) {
      this.drawMeasure(project, near);
      this.drawMarks();
      this.drawLabels();
    } else this.written = [];
    c.globalAlpha = 1;
    if (bare) return;
    this.drawTag();
    this.drawPointed();
    this.events.onTurn?.(Math.round(compassTurn(this.camera)));
  }

  /** 实体还没到：先画恒星，不知道是哪种 */
  private drawUnknown(at: Vec3, near: number) {
    if (at[2] < near) return;
    const [x, y] = toScreen(at, this.view);
    this.drawBody({ ...UNKNOWN_STAR, x, y });
  }

  /** 背景画多浓。2D 只从正上方看，背景是空的；换 2D、3D 时渐隐渐显 */
  private get skyLevel(): number {
    return this.skyShown ? 1 - (this.camera.flat ?? 0) : 0;
  }

  private skyView(here: SkyStar): SkyView {
    const { yaw, pitch, distance: away } = this.camera;
    const { at } = this.journey ? this.passing(this.journey, performance.now()) : here;
    return { at, yaw, pitch, away: away / METERS_PER_LIGHT_YEAR };
  }

  private drawSky() {
    const { here, cross } = this;
    if (!here) return;
    // 进来的后半段才出现：前半段还看得见星图
    const passing = this.journey ? this.passing(this.journey, performance.now()).level : 1;
    const alpha = this.skyLevel * passing * (cross ? Math.max(0, cross.e * 2 - 1) : 1);
    const ratio = this.canvas.width / this.view.width;
    this.sky.draw(this.context, this.view, ratio, this.skyView(here), here.id, alpha);
  }

  /** 背景里要突出的星系：选中的圈出来并写出名称；指着的也写；指着连线时，它通往的那颗亮起来 */
  private drawPointed() {
    if (!this.skyLevel) return;
    const { pointed, chosen } = this;
    const line = this.tag && this.traced.find((item) => item.line.key === this.tag!.key)?.line;
    if (chosen && chosen !== pointed?.id) this.drawStar(chosen, true);
    if (pointed) pointed.box = this.drawStar(pointed.id, true);
    else if (line && line.system !== chosen) this.drawStar(line.system, false);
  }

  /** 亮起来的一颗；返回名称写在哪里 */
  private drawStar(id: number, named: boolean): Box | undefined {
    const star = this.sky.star(id);
    const spot = star && this.sky.spot(id);
    if (!star || !spot) return undefined;
    const c = this.context;
    c.fillStyle = star.color;
    c.beginPath();
    c.arc(...spot, POINTED, 0, Math.PI * 2);
    c.fill();
    if (id === this.chosen) {
      c.strokeStyle = '#ffffff';
      c.lineWidth = 1;
      c.beginPath();
      c.arc(...spot, POINTED + 4, 0, Math.PI * 2);
      c.stroke();
    }
    if (!named) return undefined;
    c.font = canvasFont('11px');
    const name = `${star.name} `;
    const security = `${star.security} `;
    const [first, second] = [c.measureText(name).width, c.measureText(security).width];
    const wide = first + second + c.measureText(star.region).width;
    const [x, y] = spot;
    const left = x + 12 + wide < this.view.width ? x + 12 : Math.max(0, x - 12 - wide);
    const box: Box = [left, y - 7, left + wide, y + 7];
    this.written.push({ id: LINK_NAME, text: `${name}${star.security}`, box });
    this.text(name, left, y, '#ffffff', 'left');
    this.text(security, left + first, y, star.color, 'left');
    this.text(star.region, left + first + second, y, NOTE_COLOR, 'left');
    return box;
  }

  /** 镜头进到球里面了：不画，否则整个画面都是它。`p`、`order`：球心在镜头里的位置 */
  private within({ radius = 0 }: SystemBody, p: Vec3, order: number): boolean {
    if (!radius) return false;
    const { distance: away, flat } = this.camera;
    if (!flat) return length(p) < radius;
    // 正交时没有离球心多远，看画面中间是不是在它里面
    const beside = Math.hypot(p[0], p[1]);
    if (beside > radius) return false;
    // 焦点在球面上方：球在它底下，照常画
    if (order - away >= Math.sqrt(radius ** 2 - beside ** 2)) return false;
    if (away < radius) return true;
    // 对准了它底下的一个实体：揭开它
    return this.locked && order < away - 1 && order < radius;
  }

  /** 过渡中星系画在一个越来越大的圆里；用完要 restore */
  private clipCross(e: number) {
    const c = this.context;
    const { width, height } = this.view;
    const full = Math.hypot(width, height) / 2;
    c.save();
    c.beginPath();
    c.arc(width / 2, height / 2, SEED_CLIP * (full / SEED_CLIP) ** e, 0, Math.PI * 2);
    c.clip();
  }

  // ---------- 星门连线 ----------

  /** 从 a 到 b 在画面上从哪里到哪里；a 不在画面里时不画 */
  private trace(
    a: Vec3,
    b: Vec3,
    project: (p: Vec3) => Vec3,
    near: number,
  ): { from: Spot; end: Spot } | undefined {
    const start = project(a);
    if (start[2] < near) return undefined;
    const { width, height } = this.view;
    const from = toScreen(start, this.view);
    if (from[0] < 0 || from[1] < 0 || from[0] > width || from[1] > height) return undefined;
    const part = clipNear(start, project(b), near);
    if (!part) return undefined;
    const box = [-OVERSHOOT, -OVERSHOOT, width + OVERSHOOT, height + OVERSHOOT] as const;
    return { from, end: exitPoint(from, toScreen(part[1], this.view), box) };
  }

  private stroke(from: Spot, end: Spot, width: number, style: string | CanvasGradient) {
    const c = this.context;
    c.lineWidth = width;
    c.strokeStyle = style;
    c.beginPath();
    c.moveTo(...from);
    c.lineTo(...end);
    c.stroke();
  }

  /** 连线这一刻指向哪里：换 2D、3D 时从原来的方向转过去 */
  private farOf(line: GateLine): Vec3 {
    const from = this.veer?.from.get(lineOf(line));
    const start = line.gate ? this.byID.get(line.gate)?.position : ([0, 0, 0] as const);
    if (!from || !start) return line.far;
    const t = Math.min(1, (performance.now() - this.veer!.start) / FLY_MS);
    return swing(start, from, line.far, t * t * (3 - 2 * t));
  }

  private drawGates(project: (p: Vec3) => Vec3, near: number) {
    this.traced = [];
    this.lights = [];
    const { lines, joins } = this.gates;
    const fade = this.shown;
    if (this.veer) {
      if (performance.now() - this.veer.start >= FLY_MS) this.veer = undefined;
      this.requestDraw();
    }
    if (!fade || !lines.length) return;
    const c = this.context;
    c.save();
    c.globalAlpha = fade;
    for (const line of lines) {
      // 隐藏了星门时只留路线用到的
      if (line.gate && this.hidden.has('gate') && !line.own?.route) continue;
      const start = line.gate ? this.byID.get(line.gate)?.position : ([0, 0, 0] as const);
      const spots = start && this.trace(start, this.farOf(line), project, near);
      if (spots) this.traced.push({ line, ...spots });
    }
    const active = this.tag?.key ?? this.gateLine(this.hovered)?.key;
    for (const route of [false, true]) {
      for (const item of this.traced) {
        const { key, system, own } = item.line;
        if (!!own?.route === route) this.drawLine(item, key === active || system === this.chosen);
      }
    }
    const ends = new Map<number, Spot>();
    for (const { from, to, color } of joins) {
      const [a, b] = [from, to].map((id) => this.byID.get(id)?.position);
      if (!a || !b) continue;
      const ahead = this.trace(a, b, project, near);
      const back = ahead ? undefined : this.trace(b, a, project, near);
      const spots = ahead ?? back;
      if (!spots) continue;
      this.stroke(spots.from, spots.end, 3, color);
      ends.set(back ? to : from, spots.from);
      ends.set(back ? from : to, spots.end);
    }
    for (const { line, from, end } of this.traced) {
      const { width, height } = this.view;
      const inset = CAMP.inset;
      if (line.camp) this.drawCamp(line.camp, from, end, CAMP.mark);
      const edge = exitPoint(from, end, [inset, inset, width - inset, height - inset]);
      if (line.farCamp) this.drawCamp(line.farCamp, edge, from, 0);
    }
    c.restore();
    if (!this.cross) this.traceLights(ends);
  }

  private gateLine(gate: number | undefined): GateLine | undefined {
    return gate ? this.gates.lines.find((line) => line.gate === gate) : undefined;
  }

  private drawLine({ line, from, end }: Traced, active: boolean) {
    const c = this.context;
    if (!line.gate) c.setLineDash([...HOP_DASH]);
    if (line.own) {
      const { route, color } = line.own;
      this.stroke(from, end, (route ? 3 : 1.6) + (active ? (route ? 1 : 0.9) : 0), color);
      c.setLineDash([]);
      return;
    }
    // 过渡时从星图的样子变过来
    const mix = this.cross ? Math.min(1, Math.max(0, (this.cross.e - 0.4) / 0.5)) : 1;
    const look = lineLook(line.colors, !!line.dash, this.colored ? 0 : mix);
    let style: string | CanvasGradient = look.colors[0];
    if (active && !this.colored) style = style.replace(/[\d.]+\)$/, '1)');
    else if (look.colors[0] !== look.colors[1]) {
      style = c.createLinearGradient(...from, ...end);
      style.addColorStop(0, look.colors[0]);
      style.addColorStop(1, look.colors[1]);
    }
    const fade = c.globalAlpha;
    for (const [part, dash] of [
      [look.solid, []],
      [look.dashed, line.dash ?? []],
    ] as const) {
      if (!part) continue;
      c.globalAlpha = fade * part;
      c.setLineDash([...dash]);
      this.stroke(from, end, active ? 2.5 : look.width, style);
    }
    c.globalAlpha = fade;
    c.setLineDash([]);
  }

  /** 从 `at` 往 `to` 加粗一段，`mark` 像素处放三角或菱形；形状和星图上的一样 */
  private drawCamp({ color, glow, diamond }: CampLook, at: Spot, to: Spot, mark: number) {
    const c = this.context;
    const tint = dimmed(color, glow);
    this.stroke(at, along(at, to, CAMP.long), 4, tint);
    const [x, y] = along(at, to, mark);
    const r = CAMP.size;
    const corners = diamond
      ? [
          [0, -r],
          [r, 0],
          [0, r],
          [-r, 0],
        ]
      : [
          [0, -r],
          [r, r * 0.8],
          [-r, r * 0.8],
        ];
    c.beginPath();
    for (const [dx, dy] of corners) c.lineTo(x + dx!, y + dy!);
    c.closePath();
    c.lineWidth = 1.5;
    c.strokeStyle = '#000000';
    c.stroke();
    c.fillStyle = tint;
    c.fill();
  }

  /** 亮光在画面上走的折线；没画出来的那几段只算长度 */
  private traceLights(ends: ReadonlyMap<number, Spot>) {
    const traced = new Map(this.traced.map((item) => [item.line.key, item]));
    const gateOf = new Map(this.gates.lines.map((line) => [line.key, line.gate]));
    this.lights = this.gates.lights.flatMap(({ stops, segments }) => {
      const spots = stops.map(({ line, edge }) => {
        const item = traced.get(line);
        return edge ? item?.end : (item?.from ?? ends.get(gateOf.get(line) ?? 0));
      });
      // 不在画面里的点并到旁边那个上，段数不变，快慢就不变
      const known = spots.find(Boolean);
      if (!known) return [];
      let last = known;
      const points = spots.map((spot) => (last = spot ?? last));
      const path = routePath(points.map(([x, y]) => [x, y, 0]));
      const parts = segments.map(({ along: kind, color, dashed }, i) => {
        const shown = kind !== 'hidden' && !!spots[i] && !!spots[i + 1];
        const star = stops[i]!.edge ? points[i + 1] : points[i];
        return { shown, color: brightOf(color), dashFrom: dashed ? star : undefined };
      });
      return path.total && parts.some(({ shown }) => shown) ? [{ path, segments: parts }] : [];
    });
  }

  private sizeGlow() {
    const { canvas, context } = this.glow!;
    canvas.width = this.canvas.width;
    canvas.height = this.canvas.height;
    const ratio = this.canvas.width / this.view.width;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.glow!.box = undefined;
  }

  private makeGlow() {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    this.canvas.after(canvas);
    this.glow = { canvas, context: canvas.getContext('2d')! };
    this.sizeGlow();
    return this.glow;
  }

  /** 把亮光挪到现在的位置，别的都不动；返回还要不要继续画下一帧 */
  private drawLight(): boolean {
    if (this.glow?.box) {
      const [left, top, right, bottom] = this.glow.box;
      this.glow.context.clearRect(left, top, right - left, bottom - top);
      this.glow.box = undefined;
    }
    const { lights } = this;
    if (!lights.length || this.motion?.matches || !this.onScreen || this.cross) return false;
    const glow = this.glow ?? this.makeGlow();
    const c = glow.context;
    const now = performance.now();
    c.globalAlpha = this.shown * Math.min(1, (now - this.lightFrom) / FADE_MS);
    c.lineWidth = LIGHT_WIDTH;
    const spots: Spot[] = [];
    for (const { path, segments } of lights) {
      for (const { segment, from, to, fromLight, toLight } of pulseGlows(path, now / 1000)) {
        const { shown, color, dashFrom } = segments[segment]!;
        if (!shown) continue;
        const [ax, ay] = pointAt(path, from);
        const [bx, by] = pointAt(path, to);
        const style = c.createLinearGradient(ax, ay, bx, by);
        style.addColorStop(0, rgba(color, fromLight));
        style.addColorStop(1, rgba(color, toLight));
        c.strokeStyle = style;
        c.beginPath();
        if (dashFrom) {
          // 虚线从恒星数起，和下面那条对齐
          const [a, b] = [
            Math.hypot(ax - dashFrom[0], ay - dashFrom[1]),
            Math.hypot(bx - dashFrom[0], by - dashFrom[1]),
          ];
          c.setLineDash([...HOP_DASH]);
          c.lineDashOffset = Math.min(a, b);
          c.moveTo(...(a < b ? ([ax, ay] as const) : ([bx, by] as const)));
          c.lineTo(...(a < b ? ([bx, by] as const) : ([ax, ay] as const)));
        } else {
          c.moveTo(ax, ay);
          c.lineTo(bx, by);
        }
        c.stroke();
        c.setLineDash([]);
        spots.push([ax, ay], [bx, by]);
      }
    }
    if (spots.length) {
      const [xs, ys] = [spots.map(([x]) => x), spots.map(([, y]) => y)];
      const box: Box = [
        Math.min(...xs) - 4,
        Math.min(...ys) - 4,
        Math.max(...xs) + 4,
        Math.max(...ys) + 4,
      ];
      glow.box = box;
      // 从图标下面过去
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = '#000000';
      for (const { x, y, size } of this.drawn) {
        if (x + size < box[0] || x - size > box[2] || y + size < box[1] || y - size > box[3]) {
          continue;
        }
        c.beginPath();
        c.arc(x, y, size, 0, Math.PI * 2);
        c.fill();
      }
      c.globalCompositeOperation = 'source-over';
    }
    return true;
  }

  /** 指着的连线通往哪里，写在指针旁边，盖在最上面 */
  private drawTag() {
    const { tag } = this;
    if (!tag) return;
    const line = this.traced.find(({ line }) => line.key === tag.key)?.line;
    if (!line) {
      this.tag = undefined;
      return;
    }
    const c = this.context;
    c.font = canvasFont('11px');
    const text = `${line.name} ${line.security}`;
    const wide = c.measureText(text).width;
    const [x, y] = tag.at;
    const left = x + 12 + wide < this.view.width ? x + 12 : Math.max(0, x - 12 - wide);
    const middle = y - 26 > 0 ? y - 19 : y + 19;
    tag.box = [left, middle - 7, left + wide, middle + 7];
    this.written.push({ id: LINK_NAME, text, box: tag.box });
    this.text(line.name, left, middle, '#c9d3e3', 'left');
    const after = left + c.measureText(`${line.name} `).width;
    this.text(line.security, after, middle, line.securityColor, 'left');
  }

  /** 叠着别的实体：后面错开露出最多两个图标 */
  private drawBehind({ members: all, folded, x, y }: Drawn) {
    const members = all.slice(0, all.length - folded);
    const c = this.context;
    c.globalAlpha = 0.65 * this.shown;
    // 先露出别的种类
    const kinds = [...new Set(members.map(({ kind }) => kind))].slice(1);
    const shown = [...kinds, ...members.slice(1).map(({ kind }) => kind)].slice(0, 2);
    for (const step of [2, 1]) {
      const kind = shown[step - 1];
      const icon = members[step] && kind && this.icons.get(kind);
      if (!icon || !icon.complete || !icon.naturalWidth) continue;
      c.drawImage(icon, Math.round(x - 8 + step * 5), Math.round(y - 8 - step * 5), 16, 16);
    }
    c.globalAlpha = this.shown;
  }

  /** 模型没准备成：等着放的特效也放不了 */
  private dropPressed() {
    if (this.pressed) this.events.onShow?.(this.pressed.id, 'failed');
    this.pressed = undefined;
  }

  private loadModels() {
    if (this.modelsAsked || this.paused) return;
    this.modelsAsked = true;
    this.opening = true;
    const ticket = this.asking;
    loadSimpleModels()
      .then((make) => {
        if (this.disposed || ticket !== this.asking || !make) return;
        this.models = make(
          () => {
            this.slow.restart();
            this.rest();
            this.requestDraw();
          },
          this.effective,
          (id, state) => this.events.onShow?.(id, state),
        );
        if (this.pressed) this.models.press(this.pressed.id, this.pressed.kind);
        this.pressed = undefined;
        this.preload();
        this.requestDraw();
      })
      // 浏览器不支持 WebGL 时一直用图标
      .catch((error: unknown) => console.warn('[system map] models are off:', error))
      .finally(() => {
        if (ticket !== this.asking) return;
        this.opening = false;
        this.dropPressed();
        this.tell();
      });
  }

  /** 这个实体放大后画什么；只有图标的是空的 */
  private partsOf(
    { id, kind, look, model, position }: SystemBody,
    lookOfStation = (station: number) => this.models?.lookOfStation(station),
  ): readonly SimplePart[] {
    // 虫洞效应在地图上只画光
    if (kind === 'effect') return [];
    if (look) return [{ graphicID: look.recipe, ball: { pattern: look.pattern } }];
    if (kind === 'station' || kind === 'gate') {
      const own = kind === 'station' ? lookOfStation(id) : undefined;
      const graphicID = own ?? model?.graphicID;
      if (!graphicID || !model?.radius) return [];
      const line = kind === 'gate' ? this.gateLine(id) : undefined;
      const far = line && this.farOf(line);
      return [{ graphicID, rotation: facingOf(id) ?? (far && gateTurn(position, far)) }];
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

  /** 停留一会儿之后，在后台下载这个星系会用到的小模型 */
  private preloadLater() {
    this.endPreload();
    if (this.paused || this.disposed || !this.arrived || document.hidden) return;
    const timer = setTimeout(() => void this.preloadSystem(), PRELOAD_AFTER);
    this.stopPreload = () => clearTimeout(timer);
  }

  private endPreload() {
    this.stopPreload?.();
    this.stopPreload = undefined;
    // 等着的看到已经停了就结束
    for (const go of this.resting.splice(0)) go();
  }

  private async preloadSystem() {
    let stopped = false;
    this.stopPreload = () => (stopped = true);
    if (!preloadAllowed()) return;
    // 没下成照旧，要看的时候再下
    const preloader = await loadPreloader().catch(() => undefined);
    if (stopped || !preloader) return;
    const items = this.bodies.flatMap((body) => {
      const { id, kind, position } = body;
      if (kind === 'effect' || this.hidden.has(kind)) return [];
      const parts = this.partsOf(body, preloader.lookOfStation);
      const key = preloader.keyOf(parts);
      return key ? [{ key, kind, position, parts, onward: id === this.gates.onward }] : [];
    });
    const ordered = preloadOrder(items, this.camera.target);
    this.stopPreload = preloader.start(ordered, this.quality, () => this.whenIdle());
  }

  /** 正在看的东西下完了 */
  private whenIdle(): Promise<void> {
    if (!this.models?.busy()) return Promise.resolve();
    return new Promise((go) => this.resting.push(go));
  }

  private rest() {
    if (this.resting.length && !this.models?.busy()) {
      for (const go of this.resting.splice(0)) go();
    }
  }

  /** 直射光剩下几成。行星不算：按中心一点算，卫星的小影子会让整颗变暗 */
  private shareOf({ id, kind, position }: SystemBody): number {
    if (kind === 'star' || kind === 'effect' || kind === 'planet') return 1;
    let share = this.shares.get(id);
    if (share === undefined) {
      const star = this.bodies.find((body) => body.kind === 'star');
      const blockers = this.bodies.flatMap(({ kind: other, position, radius }) =>
        radius && (other === 'planet' || (other === 'moon' && kind !== 'moon'))
          ? [{ position, radius }]
          : [],
      );
      share = sunShare(position, star?.radius, blockers);
      this.shares.set(id, share);
    }
    return share;
  }

  /**
   * 画模型；没有、还没备好时返回 false，照旧画图标。等过的换上时在图标上面渐显：
   * `under` 画下面的图标，单色的球一直垫着，图标跟着变淡
   */
  private drawModel(
    { body, x, y, size }: Drawn,
    parts: readonly SimplePart[],
    extent: number,
    light: Vec3,
    under?: (level: number) => void,
  ): boolean {
    if (!this.models) {
      this.pending.add(body.id);
      this.loadModels();
      return false;
    }
    if (!this.models.ready(parts)) this.pending.add(body.id);
    else if (this.pending.delete(body.id) && !this.motion?.matches) {
      this.appearing.set(body.id, performance.now());
    }
    const level = this.appeared(body.id);
    if (level < 1) {
      under?.(1 - level);
      this.context.globalAlpha = this.shown * level;
    }
    const { right, up, forward } = cameraAxes(this.camera);
    const pose = { right, up, toward: scale(forward, -1) };
    const lens = narrowOf(this.camera);
    const view = { ...this.view, focal: lensOf(this.camera, this.view), lens };
    const alive = this.alive.has(body.id);
    const flat = this.mode === '2d';
    if (body.kind === 'gate' && alive && !flat && this.quality.boards && size >= BOARDS.from) {
      this.askBoards();
    }
    const boards = this.boards.get(body.id);
    const drawn = this.models.draw(this.context, view, pose, {
      parts,
      x,
      y,
      radius: size,
      extent,
      light,
      sun: this.shareOf(body),
      alive,
      id: body.id,
      flat,
      signs: boards?.signs,
      // 还不知道归谁的时候先不放
      noPosters: body.kind === 'gate' && !boards?.posters,
    });
    this.context.globalAlpha = this.shown;
    return drawn;
  }

  /** 刚换上的模型显出来几成 */
  private appeared(id: number): number {
    const from = this.appearing.get(id);
    if (from === undefined) return 1;
    const t = (performance.now() - from) / FADE_MS;
    if (t < 1) {
      this.requestDraw();
      return t;
    }
    this.appearing.delete(id);
    return 1;
  }

  /** 恒星、行星、卫星：一个球加客户端里的低清贴图 */
  private drawBall(item: Drawn, light: Vec3, under?: (level: number) => void): boolean {
    return !!item.body.look && this.drawModel(item, this.partsOf(item.body), 1, light, under);
  }

  /** 恒星的光晕和光条。画在后面的实体会盖住它；被行星、卫星挡住中心时整个消失 */
  private drawSunFlare({ body, x, y, size, order }: Drawn, color: string) {
    const { width, height } = this.view;
    const level = flareLevel(size);
    if (!level) return;
    const out = Math.max(0, -x, x - width, -y, y - height);
    const balls = this.drawn.filter(
      (item) =>
        (item.body.kind === 'planet' || item.body.kind === 'moon') &&
        item.order < order &&
        item.size > BODY_FROM,
    );
    const share = openShare([x, y], balls) * Math.max(0, 1 - out / FLARE_EDGE) * this.shown;
    drawFlare(this.context, [x, y], color, body.typeID, level * share, width);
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
      if (body.kind === 'star') {
        if (core > 9) this.drawBall(item, [0, 0, 1]);
        if (this.effective.lights) this.drawSunFlare(item, color);
      }
      return;
    }
    // 恒星在原点
    const light = scale(body.position, -1 / (length(body.position) || 1));
    const ball = body.kind === 'planet' || body.kind === 'moon';
    const plain = () => this.drawPlainBall(item, light);
    const fading = (level: number) => {
      c.globalAlpha = this.shown * level;
      this.drawIcon(item, false);
    };
    if (item.size > BODY_FROM && this.drawBall(item, light, ball ? plain : fading)) return;
    if ((body.kind === 'station' || body.kind === 'gate') && item.size > MODEL_FROM) {
      const parts = this.partsOf(body);
      if (parts.length && this.drawModel(item, parts, body.model!.radius!, light, fading)) return;
    }
    if (body.kind === 'belt' && item.size > BELT_FROM) {
      if (this.drawModel(item, this.partsOf(body), 1, light, fading)) return;
    }
    if (ball && item.size > BODY_FROM) plain();
    else this.drawIcon(item);
  }

  /** 没有贴图、还没备好的行星和卫星：单色的，向着恒星的一面亮 */
  private drawPlainBall({ body, x, y, size }: Drawn, light: Vec3) {
    const c = this.context;
    const { right, up } = cameraAxes(this.camera);
    const shift = size * 0.65;
    const [lx, ly] = [x + dot(light, right) * shift, y - dot(light, up) * shift];
    const shade = c.createRadialGradient(lx, ly, 0, lx, ly, size * 1.7);
    const color = this.colorOf(body);
    shade.addColorStop(0, color);
    shade.addColorStop(0.45, color);
    shade.addColorStop(1, '#070a10');
    c.fillStyle = shade;
    c.beginPath();
    c.arc(x, y, size, 0, Math.PI * 2);
    c.fill();
  }

  /** `only`：这个实体只画图标，名称和点按的范围按图标算 */
  private drawIcon(item: Drawn, only = true) {
    const c = this.context;
    const { body, x, y } = item;
    const icon = this.icons.get(body.kind);
    if (icon?.complete && icon.naturalWidth) {
      c.drawImage(icon, Math.round(x - 8), Math.round(y - 8), 16, 16);
      if (body.kind === 'planet') {
        c.fillStyle = this.colorOf(body);
        c.beginPath();
        c.arc(x, y, 3, 0, Math.PI * 2);
        c.fill();
      }
      if (only) item.size = 8;
      return;
    }
    c.fillStyle = this.colorOf(body);
    c.beginPath();
    c.arc(x, y, 3, 0, Math.PI * 2);
    c.fill();
    if (only) item.size = 4;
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
    const over = this.tag || this.pointed ? LINK_NAME : this.hovered;
    const found =
      this.written.find(
        ({ box }) =>
          x - left >= box[0] && x - left <= box[2] && y - top >= box[1] && y - top <= box[3],
      ) ?? this.written.find(({ id }) => id === over);
    if (!found) return undefined;
    const [x0, y0, x1, y1] = found.box;
    const box = { left: x0 + left, top: y0 + top, right: x1 + left, bottom: y1 + top };
    return {
      text: found.text,
      box: found.id === over ? aroundPointer(box, x, y) : box,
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
    for (const item of [...this.drawn].sort((a, b) => rank(a) - rank(b) || a.order - b.order)) {
      const active = rank(item) < 0;
      if (!this.labels && !active) continue;
      const more = item.members.length - 1;
      const behind = more - item.folded;
      const name = more ? `${item.body.name} +${more}` : item.body.name;
      // 指着星门时加上目的地的安全等级
      const to = item.body.id === this.hovered ? this.gateLine(item.body.id) : undefined;
      const text = to ? `${name} ${to.security}` : name;
      const wide = c.measureText(text).width;
      // 后面露出的图标占着右上角
      const right = item.x + item.size + 5 + Math.min(behind, 2) * 5;
      const left = item.x - item.size - 5;
      /** 先写在右边；右边放不下或被占了写在左边 */
      const place = (width: number, below: number) => {
        const boxes = [right, left - width].map((x): Box => [
          x,
          item.y - 7,
          x + width,
          item.y + 7 + below,
        ]);
        const inside = boxes.filter((box) => box[0] > 0 && box[2] < this.view.width);
        const free = inside.find(
          (box) =>
            !taken.some((other) => crosses(box, other)) &&
            !icons.some((other) => other.item !== item && crosses(box, other.box)),
        );
        return { free, fallback: inside[0] ?? boxes[0]! };
      };
      // 下面还有一行说明的，先找放得下两行的地方；没有时只写名称
      const note = this.notes.get(item.body.id);
      const marksWide = (note?.marks.length ?? 0) * (NOTE_MARK + NOTE_GAP);
      const noteWide = note ? marksWide + c.measureText(note.text).width : 0;
      const both = note && place(Math.max(wide, noteWide), NOTE_LINE).free;
      const single = both ? undefined : place(wide, 0);
      const area = both ?? single?.free ?? (active ? single?.fallback : undefined);
      if (!area) continue;
      taken.push(area);
      // 写在左边时两行都靠着图标
      const startOf = (width: number) => (area[0] === right ? right : area[2] - width);
      const start = startOf(wide);
      const box: Box = [start, item.y - 7, start + wide, item.y + 7];
      this.written.push({ id: item.body.id, text, box });
      this.text(name, box[0], item.y, active ? '#ffffff' : '#aebbd0', 'left');
      if (note && both) {
        const y = item.y + NOTE_LINE;
        const x = startOf(noteWide);
        note.marks.forEach((mark, index) =>
          c.drawImage(
            mark,
            x + index * (NOTE_MARK + NOTE_GAP),
            y - NOTE_MARK / 2,
            NOTE_MARK,
            NOTE_MARK,
          ),
        );
        this.text(note.text, x + marksWide, y, NOTE_COLOR, 'left');
      }
      if (to) {
        const after = box[0] + c.measureText(`${name} `).width;
        this.text(to.security, after, item.y, to.securityColor, 'left');
      }
    }
  }

  dispose() {
    this.endJourney();
    this.disposed = true;
    this.stopTicking();
    this.endPreload();
    document.removeEventListener('visibilitychange', this.wake);
    this.models?.dispose();
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.visibility?.disconnect();
    this.motion?.removeEventListener?.('change', this.motionChanged);
    this.glow?.canvas.remove();
    this.detach();
    this.zooming.dispose();
    this.container.removeEventListener('keydown', this.keyDown);
    this.canvas.remove();
  }
}
