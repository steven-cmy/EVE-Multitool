/**
 * 星图渲染（three.js / WebGL）：约 8000 个点画成一个 Points，连线画成 LineSegments。
 * 2D 和 3D 共用：2D 是禁止旋转的正交俯视，3D 是可旋转的透视相机。
 * 只在画面有变化时渲染一帧（手机省电）；图上有路线时亮光一直在动，但文字只在视角或内容变化时重排。
 * 文字是盖在画布上的 HTML，放大后逐级出现，互相重叠的不显示。
 * 2D 放大到一定程度后，小点渐渐变成写着数值的圆（见 discLayer.ts）。
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  type InterleavedBufferAttribute,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MOUSE,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  ShaderMaterial,
  Spherical,
  SphereGeometry,
  TOUCH,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { aroundPointer, setDrawnText, type DrawnText } from '@/shared/names/nameAtPoint';
import type { MapMode } from '@/shared/route/types';
import {
  DISC_SIZE,
  DiscLayer,
  discStage,
  RIM,
  settledGrow,
  type Arrow,
  type Disc,
} from './discLayer';
import {
  distanceFade,
  landmarkFade,
  layoutLabels,
  type LabelArea,
  type LabelBox,
} from './labelLayout';
import { fromAbove, northUp } from '../domain/compass';
import type { Vec3 } from '@/shared/orbit/camera';
import { startsAndGhosts } from './nodeMotion';
import { brighten } from './lineLook';
import { MapZoom } from '@/shared/orbit/mapZoom';
import { KEY_PAN, KEY_TURN, mapKey } from '@/shared/orbit/keys';
import { attachMapPointer, DRAG_THRESHOLD, type ClickKeys } from '@/shared/orbit/pointer';
import { displaySecurity } from '@/shared/route/security';
import { arcPoints } from './arc';
import { mapSecurityColor } from './splitNull';
import { maxGlows, pointAt, pulseGlows, routePath, type RoutePath } from './routePulse';
import { canvasFont, whenMapFontsReady } from '@/shared/orbit/canvasFont';

export interface MapPoint {
  id: number;
  x: number;
  y: number;
  z: number;
  /** 这个点代表整个星域或星座 */
  group?: { level: 'region' | 'constellation'; name: string };
}

export interface MapLabel {
  id: number;
  text: string;
  x: number;
  y: number;
  z: number;
  /** 名称后面写安全等级 */
  security?: number;
  /** 选中的星域里的星座：加细边框，较早出现 */
  framed?: boolean;
  /** 选中的星座里的星系：较早出现 */
  member?: boolean;
}

/** 连线在星座内、跨星座、跨星域 */
export type LinkKind = 'inside' | 'constellation' | 'region';

/** 每一级里靠前的优先显示 */
export interface LabelLevels {
  region: MapLabel[];
  constellation: MapLabel[];
  system: MapLabel[];
}

/** 画在 from 通往 to 的那道星门上 */
export interface GateMark {
  from: number;
  to: number;
  color: string;
  /** 亮度，0 到 1 */
  glow: number;
  /** 画成菱形，不是三角形 */
  diamond?: boolean;
}

/** note 是选中的星系旁边的说明 */
export type LabelLevel = keyof LabelLevels | 'landmark' | 'note';

/** 每个点怎么画 */
export interface NodeLook {
  color: (id: number) => string;
  /** 直径是平常的几倍 */
  size?: (id: number) => number;
  /** 放大后写在圆里的 */
  text?: (id: number) => string;
  /** 没有数值的点用的颜色；放大后画成灰色的圆 */
  none?: string;
}

export interface StarMapEvents {
  onPick: (id: number, keys: ClickKeys) => void;
  /** 点了星域或星座的名称；视角由这里移过去 */
  onArea?: (level: 'region' | 'constellation', id: number) => void;
  /** 点了地标的名称 */
  onLandmark?: (id: number) => void;
  /** 右键单击或长按；点在空白处时没有 id。`page` 是窗口坐标 */
  onMenu?: (id: number | undefined, page: { x: number; y: number }) => void;
  /** 3D 里视角绕竖轴转了多少度；0 是北朝上 */
  onTurn?: (degrees: number) => void;
  /** 画布上有按下动作 */
  onPress?: () => void;
  /** 放大到头后还在继续放大：0 到 1，1 是该进去了；离开这一头时是 undefined */
  onEdge?: (share: number | undefined) => void;
  /** 快放大到头时，画面中间是哪个星系 */
  onCentre?: (id: number | undefined) => void;
}

/** 超过这个「像素 / 光年」才出现星座名、星系名 */
const CONSTELLATION_ZOOM = 9;
const SYSTEM_ZOOM = 16;
/** 点星座名、移近一个星系时放大到多少；2D 里已经变成圆 */
const CLOSE_ZOOM = { '2d': 110, '3d': 38 };
/** 最近放大到多少：2D 是像素 / 光年，3D 是离焦点多少光年。再近也没有新东西 */
const MAX_ZOOM = 200;
const MIN_DISTANCE = 5;
/** 变成圆以后画面里的星系少了，名称全写 */
const MAX_LABELS = { dots: 180, discs: 500 };
const LABEL_FONT: Record<LabelLevel, [style: string, height: number]> = {
  region: ['600 13px', 18],
  constellation: ['12px', 16],
  system: ['11px', 14],
  landmark: ['italic 12px', 16],
  note: ['600 12px', 16],
};
/** 画的先后：线都在星系的点下面，标记和圆圈在上面 */
const ORDER = {
  sphere: -1,
  lit: 0.3,
  route: 0.4,
  pulse: 0.5,
  bridges: 0.35,
  markLines: 0.6,
  halo: 0.8,
  rim: 0.9,
  cloud: 1,
  rings: 3,
  marks: 5,
};
const ROUTE_WIDTH = 3;
/** 比星系的点或圆大多少（像素），小点时和变成圆以后 */
const RING_PAD: Pads = [7, 11];
const HALO_PAD: Pads = [5, RIM + 4];
const RIM_PAD: Pads = [0, RIM];
/** 星系点的直径（像素） */
const DOT_SIZE = { '2d': 6, '3d': 4.5 };
/** 连线平时的浓淡；有选中的星座时其他的更暗 */
const GATE_OPACITY = { plain: 0.5, dimmed: 0.25 };
/** 变成圆以后的浓淡 */
const DISC_GATE_OPACITY: Record<LinkKind, number> = {
  inside: 0.95,
  constellation: 0.75,
  region: 0.55,
};
const NONE_DISC = new Color('#8c8c8c');
/** 从选中的部分通往外面的连线，比里面的暗多少 */
const LEAVING_FADE = 0.4;
/** 跨星座画短虚线，跨星域画长虚线（像素：线段、间隔） */
export const DASH: Record<LinkKind, [dash: number, gap: number] | undefined> = {
  inside: undefined,
  constellation: [4, 3],
  region: [12, 5],
};
const LINK_KINDS = Object.keys(DASH) as LinkKind[];
const BACKGROUND = '#0b0f16';
/** 和样式里的 letter-spacing 一致；星域名另外写成全大写 */
const LETTER_SPACING: Record<LabelLevel, number> = {
  region: 2,
  constellation: 0,
  system: 0,
  landmark: 1,
  note: 0,
};
const PICK_RADIUS = 14;
const FOV = 45;
const FLY_MS = 350;
/** 远近已经到头，只移到正中间 */
const CENTRE_MS = 200;
/** 3D 里离焦点多少光年以内才算在中间 */
const CENTRE_REACH = 3;
/** 3D 刚打开时从哪边看过去：从上往下，稍微偏南 */
const TILT = new Vector3(0, 0.94, 0.34);

const ease = (start: number, ms = FLY_MS) => {
  const t = Math.min(1, (performance.now() - start) / ms);
  return t * t * (3 - 2 * t);
};

/** 视角：焦点、相机相对焦点的位置，2D 还有放大倍数 */
interface View {
  target: Vector3;
  offset: Vector3;
  zoom: number;
}
/** 存下来、之后原样恢复的视角 */
export interface StarView extends View {
  /** 焦点锁在一个星系上 */
  locked: boolean;
}
/** 移到一个星系或地标时的选项 */
export interface FocusOptions {
  /** 移过去后的远近；不给时放大到能看见它周围 */
  zoom?: number;
  /** 恢复成刚打开时的角度和固定的远近 */
  level?: boolean;
}

const securityText = (label: MapLabel) =>
  label.security === undefined ? '' : displaySecurity(label.security).toFixed(1);
/** 名称加上后面的安全等级 */
const fullText = (label: MapLabel) => `${label.text} ${securityText(label)}`.trimEnd();

const dot = (ring: boolean): CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.beginPath();
  context.arc(32, 32, 28, 0, Math.PI * 2);
  if (ring) {
    context.lineWidth = 7;
    context.strokeStyle = '#fff';
    context.stroke();
  } else {
    context.fillStyle = '#fff';
    context.fill();
  }
  return new CanvasTexture(canvas);
};

/** 星门上的标记：三角形或菱形，和星系的圆点、圆圈区分开 */
const polygon = (...corners: [number, number][]): CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.beginPath();
  for (const [x, y] of corners) context.lineTo(x, y);
  context.closePath();
  context.fillStyle = '#fff';
  context.fill();
  // 黑边：和同色的星系点分得开
  context.lineWidth = 7;
  context.stroke();
  return new CanvasTexture(canvas);
};
const triangle = () => polygon([32, 5], [61, 57], [3, 57]);
const diamond = () => polygon([32, 3], [61, 32], [32, 61], [3, 32]);
/** 同样的标记缩小放在右上角：标在合并后的点旁边，不盖住点 */
const cornerTriangle = () => polygon([51, 3], [62, 22], [40, 22]);
const cornerDiamond = () => polygon([51, 1], [62, 12], [51, 23], [40, 12]);

/** 半透明的白球：边缘比中间亮一些，看得出是球 */
const glass = () =>
  new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 place = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalMatrix * normal;
        vView = -place.xyz;
        gl_Position = projectionMatrix * place;
      }`,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
        gl_FragColor = vec4(1.0, 1.0, 1.0, 0.04 + 0.08 * edge * edge);
      }`,
  });

const material = (size: number, shape: CanvasTexture) =>
  new PointsMaterial({
    size,
    map: shape,
    vertexColors: true,
    sizeAttenuation: false,
    transparent: true,
    alphaTest: 0.3,
    depthTest: false,
  });

/** 小点时、变成圆以后各是多少 */
type Pads = [dots: number, discs: number];
const between = ([dots, discs]: Pads, stage: number) => dots + (discs - dots) * stage;
/** 画在星系位置上的几层共用：点的直径、变成圆变了多少、屏幕像素比 */
interface Look {
  dotSize: { value: number };
  stage: { value: number };
  ratio: { value: number };
}
/**
 * 跟着星系的点一起变大小的一层：直径是点的直径（乘以顶点属性 grow）加上 pads。
 * 顶点属性 fade 是 1 的，变成圆以后画成灰色；圆圈（ring）则缩没，让位给选中的菱形。
 */
const nodePaint = (look: Look, pads: Pads = [0, 0], { ring = false, shade = 0 } = {}) => {
  const paint = material(1, dot(ring));
  paint.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look, {
      pads: { value: pads },
      ring: { value: ring ? 1 : 0 },
      shade: { value: shade },
      none: { value: NONE_DISC },
      back: { value: new Color(BACKGROUND) },
    });
    shader.vertexShader = `
      attribute float grow;
      attribute float fade;
      uniform float dotSize, stage, ratio, ring, shade;
      uniform vec2 pads;
      uniform vec3 none, back;
      ${shader.vertexShader}`.replace(
      'gl_PointSize = size;',
      `float off = fade * stage;
      vColor.rgb = mix(mix(vColor.rgb, none, off * (1.0 - ring)), back, shade);
      gl_PointSize = ratio * (1.0 - off * ring)
        * (mix(pads.x, pads.y, stage) + dotSize * (1.0 + (grow - 1.0) * (1.0 - 0.65 * stage)));`,
    );
  };
  return paint;
};

const plainSize = (geometry: BufferGeometry, count: number) =>
  geometry.setAttribute('grow', new BufferAttribute(new Float32Array(count).fill(1), 1));

const routePaint = () =>
  new LineMaterial({
    vertexColors: true,
    linewidth: ROUTE_WIDTH,
    depthTest: false,
    transparent: true,
  });

export class StarMap {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private ortho = new OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
  private perspective = new PerspectiveCamera(FOV, 1, 0.1, 100000);
  private controls?: OrbitControls;
  private mode: MapMode = '2d';
  /** 所有星系的位置；points 是现在画出来的点，合并时有些是星座或星域 */
  private places = new Map<number, MapPoint>();
  private points: readonly MapPoint[] = [];
  private index = new Map<number, number>();
  /** 画得比平常大的点：放大到几倍 */
  private grow = new Map<number, number>();
  private look: Look = { dotSize: { value: 0 }, stage: { value: 0 }, ratio: { value: 1 } };
  private discs = new DiscLayer();
  private textOf: (id: number) => string = () => '';
  /** 跨星域的连线，放大后两头加箭头 */
  private farEdges: readonly [number, number][] = [];
  /** 选中的星系；圈着它的另一种颜色（起止点等）用来画菱形的框 */
  private chosen?: { id: number; outline?: string };
  private note = '';
  private cloud?: Points;
  /** 圆外面较暗的一圈，和 cloud 共用顶点 */
  private rim?: Points;
  private gates: LineSegments[] = [];
  private edges: readonly [number, number][] = [];
  /** 只画碰到这些点的连线；没有时全画 */
  private linkScope?: ReadonlySet<number>;
  private kindOf: (a: number, b: number) => LinkKind = () => 'inside';
  /** 选中的部分里的，和从它通往外面的连线 */
  private litGates: LineSegments2[] = [];
  private lit: ReadonlySet<number> = new Set();
  private rings?: Points;
  private route?: LineSegments2;
  /** 路线经过的星系，点外面留一圈底色，和线分得开 */
  private halo?: Points;
  private bridges?: LineSegments2;
  private landmarks: readonly MapLabel[] = [];
  private sphere?: Mesh;
  private marks: Points[] = [];
  private markLines?: LineSegments2;
  private labels: LabelLevels = { region: [], constellation: [], system: [] };
  private labelOf = new Map<number, MapLabel>();
  /** 不管放大到哪一级都显示名称的星系（选中的、路线的起止点）；path 是路线上的其他星系 */
  private pinned: readonly number[] = [];
  private path: readonly number[] = [];
  private hovered?: number;
  private pinnedLandmark?: number;
  private labelNodes = new Map<string, HTMLElement>();
  private widths = new Map<string, number>();
  private disposed = false;
  private measure = document.createElement('canvas').getContext('2d')!;
  private systemNames = true;
  /** 选中的星系所在的星域和星座：名称最亮 */
  private home: ReadonlySet<number> = new Set();
  /** 视角或内容变了，文字要重排 */
  private stale = true;
  private pulse?: { line: LineSegments2; path: RoutePath; colors: [Color, Color][] };
  private motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  private onScreen = true;
  private visibility?: IntersectionObserver;
  private frame = 0;
  private width = 1;
  private height = 1;
  private observer: ResizeObserver;
  private detach!: () => void;
  /** held：画面留着，不再画；paused：连画布也放掉 */
  private halted?: 'held' | 'paused';
  private centre?: number;
  /** 触屏上按着的手指 */
  private touches = new Map<number, { x: number; y: number }>();
  private pinchBegins = false;
  private framed: MapPoint[] = [];
  /** 3D 里焦点锁在某个星系上：双指也朝它缩放，直到平移或重新取景 */
  private locked?: Vector3;
  private readonly zooming = new MapZoom({
    room: () => this.room(),
    apply: (amount) => this.zoomIn(amount),
    wake: () => this.requestRender(),
    still: () => !!this.motion?.matches,
    edge: { side: 'nearer', on: (share) => this.events.onEdge?.(share) },
  });
  private flight?: { from: View; to: View; start: number; ms?: number };
  /** 刚换了数据，还没画过：视角直接到位，不用动画 */
  private fresh = true;
  /** 星系画在哪个点上 */
  private nodeOf: (id: number) => number = (id) => id;
  /** 每个点现在画在哪里（x、y、z 依次排列，和 points 同序）；移动时和点的位置不同 */
  private shown: Float32Array = new Float32Array();
  /** 点正在从 from 移到自己的位置；ghosts 是正在并进别的点、到位后消失的旧点 */
  private motionOf?: {
    start: number;
    from: Float32Array;
    to: Float32Array;
    ghosts?: { points: Points; from: Float32Array; to: Float32Array };
    /** 整张图都在动（换 2D、3D）：文字和其他线到位后才出现 */
    whole: boolean;
  };
  /** 换 2D、3D 之前每个点在画布上的位置 */
  private kept?: Map<number, [x: number, y: number]>;

  constructor(
    private container: HTMLElement,
    private overlay: HTMLElement,
    private events: StarMapEvents,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.style.touchAction = 'none';
    container.style.overscrollBehavior = 'none';
    overlay.style.touchAction = 'none';
    container.prepend(canvas, this.discs.canvas);
    this.look.ratio.value = this.renderer.getPixelRatio();
    this.attach();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    canvas.addEventListener('pointermove', this.hover);
    canvas.addEventListener('pointerleave', this.unhover);
    setDrawnText(this.renderer.domElement, this.textAt);
    // 字体到了以后，按回退字体量过的宽度作废，圆里的数字也重画
    void whenMapFontsReady(() => {
      if (this.disposed) return;
      this.widths.clear();
      this.requestRender();
    });
    overlay.addEventListener('contextmenu', this.blockMenu);
    // 名称盖在画布上，也在容器里：指针停在名称上时一样能缩放
    container.addEventListener('wheel', this.wheel, { capture: true, passive: false });
    container.addEventListener('pointerdown', this.pinch, { capture: true });
    container.addEventListener('pointermove', this.spread, { capture: true });
    container.addEventListener('pointerup', this.lift, { capture: true });
    container.addEventListener('pointercancel', this.lift, { capture: true });
    container.addEventListener('keydown', this.keyDown);
    this.motion?.addEventListener?.('change', this.motionChanged);
    if (typeof IntersectionObserver === 'function') {
      this.visibility = new IntersectionObserver(([entry]) => {
        this.onScreen = entry?.isIntersecting ?? true;
        if (this.onScreen) this.requestRender();
      });
      this.visibility.observe(container);
    }
    this.resize();
  }

  private attach() {
    this.detach = attachMapPointer(this.renderer.domElement, {
      press: () => {
        this.finishMoves();
        this.events.onPress?.();
      },
      click: this.pickAt,
      doubleClick: (x, y) => {
        if (this.labelButtonAt(x, y)) return;
        const id = this.pick(x, y);
        if (id === undefined) return;
        if (this.mode === '2d') this.focus(id);
        else this.center(id);
      },
      menu: (x, y, page) => this.events.onMenu?.(this.pick(x, y), page),
    });
  }

  private get camera() {
    return this.mode === '2d' ? this.ortho : this.perspective;
  }

  private hover = (event: PointerEvent) => {
    // 拖动时不找；触屏没有悬停
    if (event.buttons || event.pointerType === 'touch') return;
    const label = this.labelButtonAtClient(event.clientX, event.clientY);
    const id = this.pick(event.offsetX, event.offsetY);
    this.renderer.domElement.style.cursor = label || id !== undefined ? 'pointer' : '';
    if (id === this.hovered) return;
    this.hovered = id;
    this.requestRender();
  };
  /** 名称盖在画布上，不接收指针；指着名称，或指着点时它旁边的名称 */
  private textAt: DrawnText = (x, y) => {
    for (const node of this.labelNodes.values()) {
      const box = node.getBoundingClientRect();
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
        return { text: node.textContent ?? '', box };
      }
    }
    const point = this.points[this.index.get(this.hovered ?? 0) ?? -1];
    const node = point && this.labelNodes.get(`${point.group?.level ?? 'system'}:${point.id}`);
    return (
      node && {
        text: node.textContent ?? '',
        box: aroundPointer(node.getBoundingClientRect(), x, y),
      }
    );
  };
  private unhover = () => {
    this.hovered = undefined;
    this.requestRender();
  };
  private blockMenu = (event: Event) => event.preventDefault();
  /** 自己缩放，不交给 OrbitControls */
  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!this.controls) return;
    this.finishMoves();
    this.zooming.wheel(event);
  };
  /** 只有触屏双指缩放跟着手指，其他都朝画面中心 */
  private pinch = (event: PointerEvent) => {
    this.zooming.stop();
    this.zooming.release();
    if (event.pointerType === 'touch') {
      this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.pinchBegins = this.touches.size === 2;
    }
    if (this.controls) {
      this.controls.zoomToCursor = event.pointerType === 'touch' && !this.locked;
    }
  };
  /** 双指缩放由 OrbitControls 处理，这里只量张开了多少，看有没有到头后继续放大 */
  private spread = (event: PointerEvent) => {
    const before = this.touches.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    const other = [...this.touches].find(([id]) => id !== event.pointerId)?.[1];
    this.touches.set(event.pointerId, now);
    if (!other || this.touches.size !== 2) return;
    const was = Math.hypot(before.x - other.x, before.y - other.y);
    const is = Math.hypot(now.x - other.x, now.y - other.y);
    if (!was || !is) return;
    this.zooming.pinch(Math.log(is / was), this.pinchBegins);
    this.pinchBegins = false;
  };
  private lift = (event: PointerEvent) => void this.touches.delete(event.pointerId);
  /** 离两头各还有多远（对数） */
  private room() {
    const { controls, ortho } = this;
    if (!controls) return { nearer: 0, farther: 0 };
    if (this.mode === '2d') {
      return {
        nearer: Math.log(controls.maxZoom / ortho.zoom),
        farther: Math.log(ortho.zoom / controls.minZoom),
      };
    }
    const distance = this.perspective.position.distanceTo(controls.target);
    return {
      nearer: Math.log(distance / controls.minDistance),
      farther: Math.log(controls.maxDistance / distance),
    };
  }
  /** 朝焦点靠近；负数是远离 */
  private zoomIn(amount: number) {
    const { controls, ortho, camera } = this;
    if (!controls) return;
    if (this.mode === '2d') {
      ortho.zoom = Math.min(
        Math.max(ortho.zoom * Math.exp(amount), controls.minZoom),
        controls.maxZoom,
      );
      ortho.updateProjectionMatrix();
    } else {
      const offset = camera.position.clone().sub(controls.target);
      offset.setLength(Math.max(controls.minDistance, offset.length() * Math.exp(-amount)));
      camera.position.copy(controls.target).add(offset);
    }
    controls.update();
    this.requestRender();
  }
  private keyDown = (event: KeyboardEvent) => {
    const { controls } = this;
    const key = controls && mapKey(event);
    if (!key) return;
    event.preventDefault();
    this.finishMoves();
    if ('zoom' in key) return this.zooming.key(key.zoom, event.repeat);
    this.zooming.stop();
    this.zooming.release();
    const { camera } = this;
    const offset = camera.position.clone().sub(controls.target);
    const [x, y] = key.move;
    if (this.mode === '3d') {
      const at = new Spherical().setFromVector3(offset);
      at.theta -= x * KEY_TURN * 0.006;
      at.phi -= y * KEY_TURN * 0.006;
      offset.setFromSpherical(at.makeSafe());
    } else {
      const step = KEY_PAN / this.pixelsPerLightYear();
      controls.target.add(new Vector3(x * step, -y * step, 0));
    }
    camera.position.copy(controls.target).add(offset);
    controls.update();
    this.requestRender();
  };
  private motionChanged = () => this.requestRender();

  private pickAt = (x: number, y: number, keys: ClickKeys) => {
    // 标签不接收指针事件（否则会抢走双指里的那一根手指），这里按坐标命中
    const label = this.labelButtonAt(x, y);
    if (label) return void label.click();
    const id = this.pick(x, y);
    if (id !== undefined) this.events.onPick(id, keys);
  };

  /** 画布坐标下的可点击标签（星域、星座、地标） */
  private labelButtonAt(x: number, y: number): HTMLButtonElement | undefined {
    const box = this.renderer.domElement.getBoundingClientRect();
    return this.labelButtonAtClient(box.left + x, box.top + y);
  }

  /** 窗口坐标下的可点击标签 */
  private labelButtonAtClient(x: number, y: number): HTMLButtonElement | undefined {
    for (const node of this.labelNodes.values()) {
      if (node.tagName !== 'BUTTON') continue;
      const box = node.getBoundingClientRect();
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
        return node as HTMLButtonElement;
      }
    }
  }

  private pick(x: number, y: number): number | undefined {
    let best: number | undefined;
    let distance = Math.max(PICK_RADIUS, this.look.dotSize.value / 2 + 2);
    const v = new Vector3();
    for (const point of this.points) {
      if (!this.project(point, v)) continue;
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < distance) {
        distance = d;
        best = point.id;
      }
    }
    return best;
  }

  /** 世界坐标 → 画布像素；在画面外返回 false */
  private project(point: { x: number; y: number; z: number }, out: Vector3): boolean {
    out.set(point.x, point.y, point.z).project(this.camera);
    if (out.z > 1 || out.z < -1 || Math.abs(out.x) > 1 || Math.abs(out.y) > 1) return false;
    out.x = ((out.x + 1) / 2) * this.width;
    out.y = ((1 - out.y) / 2) * this.height;
    return true;
  }

  resize() {
    if (this.halted) return;
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(this.width, this.height);
    this.discs.resize(this.width, this.height, this.renderer.getPixelRatio());
    this.perspective.aspect = this.width / this.height;
    this.perspective.updateProjectionMatrix();
    this.ortho.left = -this.width / 2;
    this.ortho.right = this.width / 2;
    this.ortho.top = this.height / 2;
    this.ortho.bottom = -this.height / 2;
    this.ortho.updateProjectionMatrix();
    this.requestRender();
  }

  /** 换布局或换数据：记下所有星系的位置，取景到给定的范围。之后要再给 setNodes */
  setData(mode: MapMode, places: MapPoint[], frameOn: MapPoint[]) {
    this.fresh = true;
    this.controls?.dispose();
    this.controls = undefined;
    this.mode = mode;
    this.places = new Map(places.map((p) => [p.id, p]));
    this.setNodes([], []);
    this.frameOn(frameOn.length ? frameOn : places);
  }

  /** 换要画的点和连线，视角不变；颜色、圆圈、路线和标记要重新给 */
  setNodes(
    points: readonly MapPoint[],
    edges: readonly [number, number][],
    kindOf: (a: number, b: number) => LinkKind = () => 'inside',
    nodeOf: (id: number) => number = (id) => id,
  ) {
    const motion = this.motionBetween(points, nodeOf);
    this.nodeOf = nodeOf;
    this.points = points;
    this.edges = edges;
    this.kindOf = kindOf;
    this.grow.clear();
    if (this.hovered && !points.some((p) => p.id === this.hovered)) this.hovered = undefined;
    this.index = new Map(points.map((p, i) => [p.id, i]));
    this.clearObject(this.cloud);
    this.clearObject(this.rim);
    this.setRoute([], []);
    this.setRings([]);
    this.setSphere(undefined, 0);
    this.setGateMarks([]);
    this.setBridges([]);

    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(points.flatMap((p) => [p.x, p.y, p.z])), 3),
    );
    this.shown = geometry.getAttribute('position').array as Float32Array;
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(points.length * 3), 3));
    plainSize(geometry, points.length);
    geometry.setAttribute('fade', new BufferAttribute(new Float32Array(points.length), 1));
    this.cloud = new Points(geometry, nodePaint(this.look));
    this.cloud.renderOrder = ORDER.cloud;
    this.rim = new Points(geometry, nodePaint(this.look, RIM_PAD, { shade: 0.7 }));
    this.rim.renderOrder = ORDER.rim;
    this.rim.frustumCulled = false;
    this.scene.add(this.cloud, this.rim);

    // 连线跟着点的颜色走，等 setColors 时再画
    this.drawGates();
    this.startMotion(motion);
  }

  /** 从现在图上的点变成新的点：展开的从原来那个点散开，合并的移过去并在一起 */
  private motionBetween(next: readonly MapPoint[], nodeOf: (id: number) => number) {
    if (this.motion?.matches || !this.points.length || !next.length) return undefined;
    const { starts, ghosts } = startsAndGhosts(
      this.places.keys(),
      { nodeOf: this.nodeOf, index: this.index },
      { nodeOf, index: new Map(next.map((p, i) => [p.id, i])) },
    );
    const now = (i: number) => this.shown.subarray(i * 3, i * 3 + 3);
    const to = new Float32Array(next.flatMap((p) => [p.x, p.y, p.z]));
    const from = to.slice();
    starts.forEach((old, i) => from.set(now(old), i * 3));
    if (!ghosts.size && from.every((value, i) => value === to[i])) return undefined;
    const gone = [...ghosts];
    const ghostTo = new Float32Array(gone.length * 3);
    gone.forEach(([, i], k) => ghostTo.set(to.subarray(i * 3, i * 3 + 3), k * 3));
    const old = gone.map(([i]) => this.points[i]!);
    return {
      from,
      to,
      whole: false,
      ghosts: gone.length
        ? {
            points: this.dots(
              old,
              old.map((p) => this.tint(p.id)),
              nodePaint(this.look),
            ),
            from: new Float32Array(gone.flatMap(([i]) => [...now(i)])),
            to: ghostTo,
          }
        : undefined,
    };
  }

  private startMotion(motion: Omit<NonNullable<StarMap['motionOf']>, 'start'> | undefined) {
    this.clearObject(this.motionOf?.ghosts?.points);
    this.motionOf = motion && { ...motion, start: performance.now() };
    const ghosts = motion?.ghosts?.points;
    if (ghosts) {
      ghosts.renderOrder = ORDER.cloud;
      ghosts.frustumCulled = false;
      this.scene.add(ghosts);
    }
    // 移动途中范围会变，不按最终位置裁掉
    if (motion) this.cloud!.frustumCulled = false;
    this.requestRender();
  }

  /** 换 2D、3D 之前调用：记下每个点在画布上的位置 */
  keepPlaces() {
    this.kept = undefined;
    if (this.motion?.matches) return;
    this.finishMoves();
    this.camera.updateMatrixWorld();
    const kept = (this.kept = new Map());
    const v = new Vector3();
    for (const { id, x, y, z } of this.points) {
      v.set(x, y, z).project(this.camera);
      if (Math.abs(v.z) <= 1) kept.set(id, [v.x, v.y]);
    }
  }

  /** 换完 2D、3D 并取好景后调用：点从原来在画布上的位置移到新的位置 */
  moveFromKept() {
    const { kept, controls } = this;
    this.kept = undefined;
    if (!kept || !controls || !this.points.length) return;
    this.camera.updateMatrixWorld();
    const depth = controls.target.clone().project(this.camera).z;
    const to = this.shown.slice();
    const from = to.slice();
    const v = new Vector3();
    this.points.forEach(({ id }, i) => {
      const spot = kept.get(id);
      if (spot)
        v.set(...spot, depth)
          .unproject(this.camera)
          .toArray(from, i * 3);
    });
    this.startMotion({ from, to, whole: true });
  }

  /** 把点和跟着点走的线挪到这一刻的位置；返回还要不要继续画下一帧 */
  private stepMotion(): boolean {
    const motion = this.motionOf;
    if (!motion || !this.cloud) return false;
    const t = ease(motion.start);
    const mix = (target: Float32Array, from: Float32Array, to: Float32Array) => {
      for (let i = 0; i < target.length; i++) target[i] = from[i]! + (to[i]! - from[i]!) * t;
    };
    mix(this.shown, motion.from, motion.to);
    this.cloud.geometry.getAttribute('position').needsUpdate = true;
    for (const object of [...this.gates, this.rings]) {
      if (!object) continue;
      const spots = object.geometry.getAttribute('position') as BufferAttribute;
      (object.userData.nodes as number[]).forEach((node, i) =>
        (spots.array as Float32Array).set(this.shown.subarray(node * 3, node * 3 + 3), i * 3),
      );
      spots.needsUpdate = true;
      object.frustumCulled = t >= 1;
      if (object instanceof LineSegments && object.material instanceof LineDashedMaterial)
        object.computeLineDistances();
    }
    if (motion.ghosts) {
      const { points, from, to } = motion.ghosts;
      const spots = points.geometry.getAttribute('position') as BufferAttribute;
      mix(spots.array as Float32Array, from, to);
      spots.needsUpdate = true;
    }
    // 不跟着移动的线和标记渐渐出现
    const fading = motion.whole
      ? [
          ...this.litGates,
          this.bridges,
          this.route,
          this.halo,
          this.pulse?.line,
          this.markLines,
          ...this.marks,
        ]
      : this.litGates;
    for (const object of fading) if (object) (object.material as LineMaterial).opacity = t;
    if (motion.whole)
      this.overlay.style.opacity = this.discs.canvas.style.opacity = t < 1 ? String(t) : '';
    if (t < 1) return true;
    this.cloud.frustumCulled = true;
    for (const object of [this.cloud, ...this.gates, this.rings])
      object?.geometry.computeBoundingSphere();
    this.clearObject(motion.ghosts?.points);
    this.motionOf = undefined;
    return false;
  }

  /** 移动途中又有操作：直接到位；只是在转角度的停在转到的地方 */
  private finishMoves() {
    if (this.turning) this.flight = undefined;
    if (this.motionOf) this.motionOf.start = -Infinity;
    if (this.flight) this.flight.start = -Infinity;
    this.stepMotion();
    this.stepFlight();
  }

  /** 只画碰到这些点的连线；undefined 恢复全画 */
  setLinkScope(ids: ReadonlySet<number> | undefined) {
    this.linkScope = ids;
    this.drawGates();
  }

  private shownEdges() {
    const scope = this.linkScope;
    return scope ? this.edges.filter(([a, b]) => scope.has(a) || scope.has(b)) : this.edges;
  }

  /** 点现在的颜色 */
  private tint(id: number): Color {
    const colors = this.cloud!.geometry.getAttribute('color') as BufferAttribute;
    return new Color().fromBufferAttribute(colors, this.index.get(id)!);
  }

  /** 星门连线：颜色从一头的点渐变到另一头的点 */
  private drawGates() {
    for (const lines of this.gates) this.clearObject(lines);
    const edges = this.shownEdges().filter(([a, b]) => this.index.has(a) && this.index.has(b));
    this.farEdges = edges.filter(([a, b]) => this.kindOf(a, b) === 'region');
    this.gates = LINK_KINDS.map((kind) => {
      const pairs = edges.filter(([a, b]) => this.kindOf(a, b) === kind);
      const [dashSize, gapSize] = DASH[kind] ?? [];
      const look = { vertexColors: true, transparent: true };
      const lines = this.lines(
        pairs,
        dashSize
          ? new LineDashedMaterial({ ...look, dashSize, gapSize })
          : new LineBasicMaterial(look),
      );
      lines.userData.nodes = pairs.flat().map((id) => this.index.get(id)!);
      const colors = pairs.flatMap((pair) => pair.flatMap((id) => this.tint(id).toArray()));
      lines.geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      lines.computeLineDistances();
      this.scene.add(lines);
      return lines;
    });
    this.drawLit();
  }

  /** 这些星系之间的连线变亮，通往外面的稍暗，其他的变暗；空的恢复原样 */
  setLit(ids: ReadonlySet<number>) {
    this.lit = ids;
    this.drawLit();
  }

  private drawLit() {
    for (const lines of this.litGates) this.clearObject(lines);
    this.litGates = [];
    const background = new Color(BACKGROUND);
    // 只选了一个星系时没有“里面”的连线，通往邻居的都亮
    const fade = this.lit.size === 1 ? 0 : LEAVING_FADE;
    for (const kind of this.lit.size ? LINK_KINDS : []) {
      const spots: number[] = [];
      const colors: number[] = [];
      for (const edge of this.shownEdges()) {
        const inner = edge.filter((id) => this.lit.has(id)).length;
        if (!inner || this.kindOf(...edge) !== kind) continue;
        const ends = this.ends([edge]);
        if (!ends.length) continue;
        spots.push(...ends);
        for (const id of edge)
          colors.push(
            ...this.tint(id)
              .lerp(background, inner === 2 ? 0 : fade)
              .toArray(),
          );
      }
      if (!spots.length) continue;
      const [dashSize, gapSize] = DASH[kind] ?? [];
      const lines = new LineSegments2(
        new LineSegmentsGeometry().setPositions(spots).setColors(colors),
        new LineMaterial({
          vertexColors: true,
          linewidth: 1.6,
          depthTest: false,
          transparent: true,
          ...(dashSize && { dashed: true, dashSize, gapSize }),
        }),
      );
      lines.computeLineDistances();
      lines.renderOrder = ORDER.lit;
      this.litGates.push(lines);
      this.scene.add(lines);
    }
    this.requestRender();
  }

  /** 小点变成圆变了多少；3D 里一直是小点 */
  private get stage(): number {
    return this.mode === '2d' ? discStage(this.ortho.zoom) : 0;
  }

  /** 星系的点或圆现在的半径 */
  private radius(id: number): number {
    const { dotSize, stage } = this.look;
    return (dotSize.value * settledGrow(this.grow.get(id) ?? 1, stage.value)) / 2;
  }

  /** 跟着远近变的：点和圆的大小、连线的浓淡、星门上的标记离圆多远 */
  private applyStage() {
    const { stage, look } = this;
    look.stage.value = stage;
    look.dotSize.value = between([DOT_SIZE[this.mode], DISC_SIZE], stage);
    if (this.rim) this.rim.visible = stage > 0;
    const dots = this.lit.size ? GATE_OPACITY.dimmed : GATE_OPACITY.plain;
    this.gates.forEach((lines, i) => {
      const full = DISC_GATE_OPACITY[LINK_KINDS[i]!] * (this.lit.size ? 0.75 : 1);
      (lines.material as LineBasicMaterial).opacity = between([dots, full], stage);
    });
    this.placeMarks(stage);
  }

  /** 圆里的数字、选中的菱形、跨星域连线的箭头 */
  private drawDiscs() {
    const { stage } = this;
    if (stage <= 0 || !this.cloud) return this.discs.clear();
    const { zoom, position } = this.ortho;
    const { width, height } = this;
    const place = (i: number) => ({
      x: (this.shown[i * 3]! - position.x) * zoom + width / 2,
      y: height / 2 - (this.shown[i * 3 + 1]! - position.y) * zoom,
    });
    const visible = ({ x, y }: { x: number; y: number }) =>
      x > -DISC_SIZE && y > -DISC_SIZE && x < width + DISC_SIZE && y < height + DISC_SIZE;
    const fades = this.cloud.geometry.getAttribute('fade');
    const discAt = (id: number, i: number) => {
      const spot = place(i);
      if (!visible(spot)) return undefined;
      const color = fades.getX(i) ? NONE_DISC : this.tint(id);
      // 颜色分量是线性的，数字用黑或白，取对比大的
      const light = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
      const disc: Disc = {
        ...spot,
        radius: this.radius(id),
        text: this.textOf(id),
        dark: light < 0.18,
      };
      return { disc, color: color.getStyle() };
    };
    const { chosen } = this;
    const found = chosen && discAt(chosen.id, this.index.get(chosen.id) ?? -1);
    const discs = this.points.flatMap(({ id }, i) =>
      id === chosen?.id ? [] : (discAt(id, i)?.disc ?? []),
    );
    const arrows: Arrow[] = [];
    for (const [a, b] of this.farEdges) {
      const [from, to] = [place(this.index.get(a)!), place(this.index.get(b)!)];
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      const radii = [this.radius(a), this.radius(b)] as const;
      // 两头离得太近，放不下箭头
      if (Math.hypot(to.x - from.x, to.y - from.y) < radii[0] + radii[1] + 36) continue;
      if (visible(from)) arrows.push({ ...from, angle, radius: radii[0] });
      if (visible(to)) arrows.push({ ...to, angle: angle + Math.PI, radius: radii[1] });
    }
    this.discs.draw(
      stage,
      discs,
      arrows,
      found && { ...found.disc, color: found.color, outline: chosen.outline ?? found.color },
    );
  }

  /** 虚线的长短按像素算，不随远近变 */
  private scaleDashes() {
    const scale = this.pixelsPerLightYear();
    for (const { material: paint } of this.gates)
      if (paint instanceof LineDashedMaterial) paint.scale = scale;
    for (const { material: paint } of this.litGates) paint.dashScale = scale;
  }

  /** 每条连线两头的坐标 */
  private ends(pairs: readonly (readonly [number, number])[]): number[] {
    const values: number[] = [];
    for (const [a, b] of pairs) {
      const from = this.points[this.index.get(a) ?? -1];
      const to = this.points[this.index.get(b) ?? -1];
      if (from && to) values.push(from.x, from.y, from.z, to.x, to.y, to.z);
    }
    return values;
  }

  private lines(pairs: readonly [number, number][], paint: LineBasicMaterial): LineSegments {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.ends(pairs)), 3));
    return new LineSegments(geometry, paint);
  }

  /** 3D：绕焦点转回北朝上，俯仰和远近不变 */
  faceNorth() {
    this.turnTo(northUp);
  }

  /** 3D：绕焦点转到正上方，北朝上，远近不变 */
  lookDown() {
    this.turnTo(fromAbove);
  }

  private turnTo(turned: (offset: Vec3) => Vec3) {
    const { controls } = this;
    if (!controls || this.mode !== '3d') return;
    // 正在移到别处：到了再转
    if (this.flight && !this.turning) this.finishMoves();
    const { x, y, z } = this.camera.position.clone().sub(controls.target);
    const offset = new Vector3(...turned([x, y, z]));
    this.fly({ target: controls.target.clone(), offset, zoom: this.ortho.zoom });
  }

  /** 只是在转角度，焦点和远近不变 */
  private get turning(): boolean {
    const { from, to } = this.flight ?? {};
    if (!from || !to || this.mode !== '3d' || !from.target.equals(to.target)) return false;
    return Math.abs(from.offset.length() / to.offset.length() - 1) < 1e-6;
  }

  /** 回到刚打开时的取景 */
  reset() {
    this.frameOn(this.framed);
  }

  /** 取景到一部分星系（一个星域或星座）；重置视角仍回到全图 */
  frameArea(ids: ReadonlySet<number>) {
    const points = [...this.places.values()].filter((point) => ids.has(point.id));
    if (points.length) this.frameOn(points, true);
  }

  private frameOn(points: MapPoint[], area = false) {
    if (!area) this.framed = points;
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    const v = new Vector3();
    for (const p of points) {
      min.min(v.set(p.x, p.y, p.z));
      max.max(v);
    }
    const center = min.clone().add(max).multiplyScalar(0.5);
    const size = max.clone().sub(min);
    const view: View = { target: center, offset: new Vector3(0, 0, 1000), zoom: 1 };
    if (this.mode === '2d') {
      view.zoom =
        0.92 *
        // 上下留出按钮的位置
        Math.min(this.width / (size.x || 1), (this.height * 0.84) / (size.y || 1));
      if (area) view.zoom = Math.min(view.zoom, CLOSE_ZOOM['2d']);
    } else {
      const fit = Math.max(size.x / Math.max(this.width / this.height, 0.6), size.z, size.y);
      const distance = Math.max(4, (fit / 2 / Math.tan((FOV / 2) * (Math.PI / 180))) * 1.05);
      view.offset = TILT.clone().multiplyScalar(distance);
    }
    if (!this.controls) this.makeControls(view.zoom);
    this.lock(undefined);
    this.fly(view);
  }

  private makeControls(zoom: number) {
    const { camera } = this;
    camera.up.set(0, 1, 0);
    const controls = new OrbitControls(camera, this.renderer.domElement);
    controls.screenSpacePanning = true;
    if (this.mode === '2d') {
      controls.enableRotate = false;
      controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
      controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN };
      controls.minZoom = zoom * 0.5;
      controls.maxZoom = MAX_ZOOM;
    } else {
      controls.minDistance = MIN_DISTANCE;
    }
    controls.addEventListener('change', () => {
      // 平移离开了锁定的星系（滚轮和旋转不会移动焦点）
      if (
        this.locked &&
        !this.flight &&
        this.locked.distanceTo(controls.target) * this.pixelsPerLightYear() > DRAG_THRESHOLD
      ) {
        this.lock(undefined);
      }
      this.requestRender();
    });
    this.controls = controls;
  }

  private lock(target: Vector3 | undefined) {
    this.locked = this.mode === '3d' ? target : undefined;
  }

  /** 3D：把焦点移到某个星系上，角度和远近不变 */
  center(id: number) {
    const point = this.placeOf(id);
    if (!point || !this.controls) return;
    const to = new Vector3(point.x, point.y, point.z);
    this.lock(to);
    this.fly({
      target: to,
      offset: this.camera.position.clone().sub(this.controls.target),
      zoom: this.ortho.zoom,
    });
  }

  /** 视角移过去；刚换数据或系统设置了减少动态效果时直接到位 */
  private fly(to: View, ms = FLY_MS) {
    const { controls } = this;
    if (!controls) return;
    this.zooming.stop();
    this.zooming.release();
    const from: View = {
      target: controls.target.clone(),
      offset: this.camera.position.clone().sub(controls.target),
      zoom: this.ortho.zoom,
    };
    const still = this.fresh || this.motion?.matches;
    this.flight = { from, to, start: still ? -Infinity : performance.now(), ms };
    if (still) this.stepFlight();
    this.requestRender();
  }

  private stepFlight() {
    const { flight, controls } = this;
    if (!flight || !controls) return;
    const { from, to } = flight;
    const t = ease(flight.start, flight.ms);
    const target = from.target.clone().lerp(to.target, t);
    const offset = to.offset.clone();
    if (t < 1) {
      // 绕着焦点转过去，走近的那一边
      const a = new Spherical().setFromVector3(from.offset);
      const b = new Spherical().setFromVector3(to.offset);
      const turn = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
      offset.setFromSphericalCoords(
        a.radius * (b.radius / a.radius) ** t,
        a.phi + (b.phi - a.phi) * t,
        a.theta + turn * t,
      );
    }
    if (this.mode === '2d') {
      this.ortho.zoom = from.zoom * (to.zoom / from.zoom) ** t;
      this.ortho.updateProjectionMatrix();
    }
    controls.target.copy(target);
    this.camera.position.copy(target).add(offset);
    controls.update();
    if (t >= 1) this.flight = undefined;
    else this.requestRender();
  }

  /** 现在的视角；正在移动时给终点 */
  get view(): StarView | undefined {
    const { controls } = this;
    if (!controls) return undefined;
    const view = this.flight?.to ?? {
      target: controls.target.clone(),
      offset: this.camera.position.clone().sub(controls.target),
      zoom: this.ortho.zoom,
    };
    return { ...view, locked: !!this.locked };
  }

  /** 直接恢复成存下来的视角；要先给过 setData */
  setView({ locked, ...to }: StarView) {
    this.lock(locked ? to.target.clone() : undefined);
    this.flight = { from: to, to, start: -Infinity };
    this.stepFlight();
    this.requestRender();
  }

  // ---------- 进出星系 ----------

  /** 画面中间的星系；没有，或者中间是合并后的点时是 undefined */
  centred(): number | undefined {
    const { controls, locked } = this;
    if (!controls) return undefined;
    if (locked) {
      for (const { id, x, y, z } of this.places.values())
        if (locked.x === x && locked.y === y && locked.z === z) return id;
    }
    const reach = Math.min(this.width, this.height) / 4;
    const v = new Vector3();
    let best: MapPoint | undefined;
    let least = Infinity;
    for (const point of this.points) {
      if (!this.project(point, v)) continue;
      const gap = Math.hypot(v.x - this.width / 2, v.y - this.height / 2);
      if (gap > reach) continue;
      const far =
        this.mode === '3d' ? controls.target.distanceTo(v.set(point.x, point.y, point.z)) : 0;
      if (far > CENTRE_REACH) continue;
      const score = this.mode === '3d' ? far : gap;
      if (score >= least) continue;
      least = score;
      best = point;
    }
    return best?.group ? undefined : best?.id;
  }

  private watchCentre() {
    const id = this.zooming.gap <= Math.LN2 ? this.centred() : undefined;
    if (id === this.centre) return;
    this.centre = id;
    this.events.onCentre?.(id);
  }

  /** 3D 里从哪个方向看；和星系里面的相机同一种写法 */
  get angle(): { yaw: number; pitch: number } | undefined {
    if (this.mode !== '3d' || !this.controls) return undefined;
    return {
      yaw: this.controls.getAzimuthalAngle(),
      pitch: Math.PI / 2 - this.controls.getPolarAngle(),
    };
  }

  /** 把一个星系移到正中间，放大到头。返回要多久（毫秒）；图上没有它时是 undefined */
  approach(id: number): number | undefined {
    const { controls } = this;
    const point = this.places.get(id);
    if (!point || !controls) return undefined;
    this.finishMoves();
    const target = new Vector3(point.x, point.y, point.z);
    const near = this.room().nearer;
    const off = target.distanceTo(controls.target) * this.pixelsPerLightYear();
    this.lock(target);
    if (near < 0.001 && off <= 2) return 0;
    const ms = near < 0.01 ? CENTRE_MS : FLY_MS;
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '3d') offset.setLength(MIN_DISTANCE);
    this.fly({ target, offset, zoom: MAX_ZOOM }, ms);
    return this.flight ? ms : 0;
  }

  /** 直接摆成刚从这个星系出来的样子：它在正中间，远近在头上。图上没有它时返回 false，视角不变 */
  place(id: number, angle?: { yaw: number; pitch: number }): boolean {
    const { controls } = this;
    const point = this.places.get(id);
    if (!point || !controls) return false;
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '3d') {
      if (angle) {
        offset.setFromSpherical(
          new Spherical(MIN_DISTANCE, Math.PI / 2 - angle.pitch, angle.yaw).makeSafe(),
        );
      } else offset.setLength(MIN_DISTANCE);
    }
    this.finishMoves();
    this.setView({
      target: new Vector3(point.x, point.y, point.z),
      offset,
      zoom: MAX_ZOOM,
      locked: this.mode === '3d',
    });
    return true;
  }

  /** 画好现在的样子，之后不再重画：过渡时只用样式放大 */
  hold() {
    this.stale = true;
    this.render();
    this.halted = 'held';
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** 不再重画，也放掉画布占的显存；要求重画的都等恢复以后 */
  pause() {
    this.halted = 'paused';
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.zooming.stop();
    this.renderer.setDrawingBufferSize(1, 1, 1);
    this.discs.resize(1, 1, 1);
  }

  /** 恢复，马上画一帧 */
  resume() {
    if (!this.halted) return;
    this.halted = undefined;
    // 切走时还按着的手指、按键不会再收到松开
    this.touches.clear();
    this.detach();
    this.attach();
    this.renewControls();
    this.zooming.stop();
    this.zooming.release();
    this.renderer.setPixelRatio(this.look.ratio.value);
    this.resize();
    this.stale = true;
    this.render();
  }

  private renewControls() {
    const { controls } = this;
    if (!controls) return;
    const { minZoom, maxZoom, target } = controls;
    controls.dispose();
    this.makeControls(this.ortho.zoom);
    const next = this.controls!;
    next.minZoom = minZoom;
    next.maxZoom = maxZoom;
    next.target.copy(target);
    next.update();
  }

  /** 现在的远近，换 2D / 3D 后用来保持一样大 */
  get zoom(): number {
    return this.pixelsPerLightYear();
  }

  /** 视角移到某个星系。二维布局里没有的星系不动 */
  focus(id: number, options?: FocusOptions) {
    const point = this.placeOf(id);
    if (point) this.moveTo(point, options);
  }

  focusLandmark(id: number, options?: FocusOptions) {
    const point = this.landmarkAt(id);
    if (point) this.moveTo(point, options);
  }

  private placeOf = (id: number) => this.places.get(id) ?? this.points[this.index.get(id) ?? -1];
  private landmarkAt = (id: number | undefined) => this.landmarks.find((p) => p.id === id);

  private moveTo(point: MapPoint, { zoom, level }: FocusOptions = {}) {
    const { controls } = this;
    if (!controls) return;
    const target = new Vector3(point.x, point.y, point.z);
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '3d') {
      const length = zoom && this.height / (2 * zoom * Math.tan((FOV / 2) * (Math.PI / 180)));
      const near = length ?? (level ? 25 : Math.min(offset.length(), 25));
      if (level) offset.copy(TILT);
      offset.setLength(near);
    }
    this.lock(target);
    this.fly({
      target,
      offset,
      zoom:
        zoom ?? (level ? CLOSE_ZOOM[this.mode] : Math.max(this.ortho.zoom, CLOSE_ZOOM[this.mode])),
    });
  }

  /** 点星域名或星座名：移过去并放大到能看见下一级 */
  private zoomTo(label: MapLabel, level: LabelLevel) {
    const controls = this.controls;
    if (!controls) return;
    const target = new Vector3(label.x, label.y, label.z);
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '3d') offset.multiplyScalar(0.4);
    this.lock(undefined);
    this.fly({
      target,
      offset,
      zoom: Math.max(
        this.ortho.zoom,
        level === 'region' ? CONSTELLATION_ZOOM * 1.4 : CLOSE_ZOOM[this.mode],
      ),
    });
  }

  setColors({ color: colorOf, size: sizeOf = () => 1, text = () => '', none }: NodeLook) {
    this.textOf = text;
    const attribute = this.cloud?.geometry.getAttribute('color') as BufferAttribute | undefined;
    if (!attribute) return;
    const grow = this.cloud!.geometry.getAttribute('grow') as BufferAttribute;
    const fade = this.cloud!.geometry.getAttribute('fade') as BufferAttribute;
    this.grow.clear();
    const color = new Color();
    const cache = new Map<string, [number, number, number]>();
    this.points.forEach((point, i) => {
      const css = colorOf(point.id);
      let rgb = cache.get(css);
      if (!rgb) {
        color.set(css);
        rgb = [color.r, color.g, color.b];
        cache.set(css, rgb);
      }
      attribute.setXYZ(i, ...rgb);
      fade.setX(i, css === none ? 1 : 0);
      const size = sizeOf(point.id);
      grow.setX(i, size);
      if (size !== 1) this.grow.set(point.id, size);
    });
    attribute.needsUpdate = grow.needsUpdate = fade.needsUpdate = true;
    this.drawGates();
  }

  /** 写出地标的名称（不画点，和游戏里一样）；不想显示时给空的 */
  setLandmarks(landmarks: readonly MapLabel[]) {
    this.landmarks = landmarks;
    this.requestRender();
  }

  /** 选中的地标：名称一直显示 */
  setPinnedLandmark(id: number | undefined) {
    this.pinnedLandmark = id;
    this.requestRender();
  }

  private dots(points: readonly MapPoint[], colors: Color[], paint: PointsMaterial): Points {
    const geometry = new BufferGeometry();
    const put = (name: string, values: number[]) =>
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), 3));
    put(
      'position',
      points.flatMap((p) => [p.x, p.y, p.z]),
    );
    put(
      'color',
      colors.flatMap((c) => [c.r, c.g, c.b]),
    );
    plainSize(geometry, points.length);
    return new Points(geometry, paint);
  }

  /** 写在选中的星系旁边的说明，放大后才显示 */
  setNote(text: string) {
    this.note = text;
    this.requestRender();
  }

  /** 圈出一些星系（选中、标记、搜索结果、跳跃范围内）；chosen 是选中的那个 */
  setRings(entries: { id: number; color: string; chosen?: boolean }[]) {
    const chosen = entries.find((entry) => entry.chosen)?.id;
    this.chosen =
      chosen === undefined
        ? undefined
        : {
            id: chosen,
            outline: entries.filter((entry) => entry.id === chosen && !entry.chosen).pop()?.color,
          };
    this.clearObject(this.rings);
    this.rings = undefined;
    const positions: number[] = [];
    const colors: number[] = [];
    const sizes: number[] = [];
    const fades: number[] = [];
    const nodes: number[] = [];
    const color = new Color();
    for (const entry of entries) {
      const node = this.index.get(entry.id) ?? -1;
      const point = this.points[node];
      if (!point) continue;
      nodes.push(node);
      positions.push(point.x, point.y, point.z);
      color.set(entry.color);
      colors.push(color.r, color.g, color.b);
      sizes.push(this.grow.get(entry.id) ?? 1);
      fades.push(entry.id === chosen ? 1 : 0);
    }
    if (positions.length) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      geometry.setAttribute('grow', new BufferAttribute(new Float32Array(sizes), 1));
      geometry.setAttribute('fade', new BufferAttribute(new Float32Array(fades), 1));
      this.rings = new Points(geometry, nodePaint(this.look, RING_PAD, { ring: true }));
      this.rings.userData.nodes = nodes;
      this.rings.renderOrder = ORDER.rings;
      this.scene.add(this.rings);
    }
    this.requestRender();
  }

  /** 跳桥：弧线，和星门的直线分得开；两头不在图上或并成一个点的不画 */
  setBridges(rows: readonly { from: number; to: number; color: string }[]) {
    this.clearObject(this.bridges);
    this.bridges = undefined;
    const spots: number[] = [];
    const colors: number[] = [];
    for (const { from, to, color } of rows) {
      const a = this.points[this.index.get(from) ?? -1];
      const b = this.points[this.index.get(to) ?? -1];
      if (!a || !b || a === b) continue;
      const arc = arcPoints(a, b, this.mode === '3d');
      const { r, g, b: blue } = new Color(color);
      for (let i = 1; i < arc.length; i++) {
        spots.push(...arc[i - 1]!, ...arc[i]!);
        colors.push(r, g, blue, r, g, blue);
      }
    }
    if (spots.length) {
      this.bridges = new LineSegments2(
        new LineSegmentsGeometry().setPositions(spots).setColors(colors),
        new LineMaterial({
          vertexColors: true,
          linewidth: 1.6,
          depthTest: false,
          transparent: true,
        }),
      );
      this.bridges.renderOrder = ORDER.bridges;
      this.scene.add(this.bridges);
    }
    this.requestRender();
  }

  /** 在星门上做标记：连线靠近 from 的一半加粗，再放一个三角；from 和 to 相同时标在点旁边 */
  setGateMarks(marks: readonly GateMark[]) {
    for (const object of [...this.marks, this.markLines]) this.clearObject(object);
    this.marks = [];
    this.markLines = undefined;
    const lines: number[] = [];
    const lineColors: number[] = [];
    const shapes = [
      { shape: triangle, sizes: [15, 15] as Pads },
      { shape: diamond, sizes: [15, 15] as Pads },
      { shape: cornerTriangle, sizes: [44, 58] as Pads },
      { shape: cornerDiamond, sizes: [44, 58] as Pads },
    ].map((kind) => ({
      ...kind,
      gates: [] as [MapPoint, MapPoint][],
      colors: [] as number[],
    }));
    for (const { from, to, color, glow, diamond: other } of marks) {
      const a = this.points[this.index.get(from) ?? -1];
      const b = this.points[this.index.get(to) ?? -1];
      if (!a || !b) continue;
      const at = (t: number) => [
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t,
        a.z + (b.z - a.z) * t,
      ];
      const { r, g, b: blue } = new Color(color).multiplyScalar(glow);
      const inside = from === to;
      if (!inside) {
        lines.push(...at(0), ...at(0.5));
        lineColors.push(r, g, blue, r, g, blue);
      }
      const target = shapes[(other ? 1 : 0) + (inside ? 2 : 0)]!;
      target.gates.push([a, b]);
      target.colors.push(r, g, blue);
    }
    if (lines.length) {
      this.markLines = new LineSegments2(
        new LineSegmentsGeometry().setPositions(lines).setColors(lineColors),
        new LineMaterial({
          vertexColors: true,
          linewidth: 4,
          depthTest: false,
          transparent: true,
        }),
      );
      this.markLines.renderOrder = ORDER.markLines;
      this.scene.add(this.markLines);
    }
    for (const { shape, sizes, gates, colors } of shapes) {
      if (!gates.length) continue;
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(gates.length * 3), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      const points = new Points(geometry, material(sizes[0], shape()));
      points.userData = { gates, sizes };
      points.frustumCulled = false;
      points.renderOrder = ORDER.marks;
      this.marks.push(points);
      this.scene.add(points);
    }
    this.requestRender();
  }

  /** 标记在连线的四分之一处；变成圆以后要在圆的外面，但不过中点 */
  private placeMarks(stage: number) {
    const clear = DISC_SIZE / 2 + RIM + 14;
    for (const points of this.marks) {
      const { gates, sizes } = points.userData as { gates: [MapPoint, MapPoint][]; sizes: Pads };
      (points.material as PointsMaterial).size = between(sizes, stage);
      const spots = points.geometry.getAttribute('position') as BufferAttribute;
      gates.forEach(([a, b], i) => {
        const length = Math.hypot(b.x - a.x, b.y - a.y) * this.ortho.zoom;
        const outside = Math.min(0.5, Math.max(0.25, clear / (length || 1)));
        const t = between([0.25, outside], stage);
        spots.setXYZ(i, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
      });
      spots.needsUpdate = true;
    }
  }

  /**
   * 按顺序连起一条路线，亮光沿着它从起点跑到终点；colors[i] 是第 i 个到下一个的颜色。
   * 导航时给 next：亮光只在第 next 个到下一个之间跑。
   */
  setRoute(route: readonly number[], colors: readonly string[], next?: number) {
    this.clearObject(this.route);
    this.route = undefined;
    this.clearObject(this.pulse?.line);
    this.pulse = undefined;
    this.clearObject(this.halo);
    this.halo = undefined;
    // 图上没有的星系跳过，颜色跟着前一段
    const kept = route.flatMap((id, i) =>
      this.index.has(id) ? [{ id, color: colors[Math.max(0, i - 1)] ?? '#35e0ff' }] : [],
    );
    const ids = kept.map((row) => row.id);
    const tints = kept.slice(1).map((row) => new Color(row.color));
    this.path = ids;
    if (ids.length > 1) {
      const pairs = ids.slice(1).map((id, i) => [ids[i]!, id] as [number, number]);
      // WebGL 的普通线只有 1 像素，路线用加宽线
      const thin = this.lines(pairs, new LineBasicMaterial());
      const geometry = new LineSegmentsGeometry().setPositions(
        thin.geometry.getAttribute('position').array as Float32Array,
      );
      geometry.setColors(tints.flatMap((c) => [c.r, c.g, c.b, c.r, c.g, c.b]));
      thin.geometry.dispose();
      (thin.material as LineBasicMaterial).dispose();
      this.route = new LineSegments2(geometry, routePaint());
      this.route.renderOrder = ORDER.route;
      this.scene.add(this.route);
      const passed = [...new Set(ids)].map((id) => this.points[this.index.get(id)!]!);
      this.halo = this.dots(
        passed,
        passed.map(() => new Color(BACKGROUND)),
        nodePaint(this.look, HALO_PAD),
      );
      this.halo.renderOrder = ORDER.halo;
      this.scene.add(this.halo);
      const only = next === undefined ? -1 : ids.indexOf(route[next]!);
      if (only >= 0 && only < tints.length)
        this.addPulse(ids.slice(only, only + 2), tints.slice(only, only + 1));
      else this.addPulse(ids, tints);
    }
    this.requestRender();
  }

  private addPulse(ids: number[], tints: Color[]) {
    const path = routePath(
      ids.flatMap((id) => {
        const point = this.points[this.index.get(id) ?? -1];
        return point ? [[point.x, point.y, point.z] as const] : [];
      }),
    );
    if (!path.total) return;
    // 和路线一样宽，叠在路线上：只是线的颜色变亮。缓冲区一次分配好，每帧只改内容
    const blank = new Float32Array(maxGlows(path.points.length - 1) * 6);
    const geometry = new LineSegmentsGeometry().setPositions(blank).setColors(blank.slice());
    const line = new LineSegments2(geometry, routePaint());
    line.renderOrder = ORDER.pulse;
    line.frustumCulled = false;
    line.visible = false;
    this.scene.add(line);
    this.pulse = {
      line,
      path,
      colors: tints.map((c) => [c, brighten(c)]),
    };
  }

  /** 把亮光挪到现在的位置；返回还要不要继续画下一帧 */
  private stepPulse(): boolean {
    if (!this.pulse) return false;
    const { line, path, colors } = this.pulse;
    line.visible = !this.motion?.matches;
    if (!line.visible) return false;
    const { geometry } = line;
    const buffer = (name: string) =>
      (geometry.getAttribute(name) as InterleavedBufferAttribute).data;
    const [position, tint] = [buffer('instanceStart'), buffer('instanceColorStart')];
    const color = new Color();
    const glows = pulseGlows(path, performance.now() / 1000);
    glows.forEach(({ segment, from, to, fromLight, toLight }, i) => {
      position.set([...pointAt(path, from), ...pointAt(path, to)], i * 6);
      const [base, bright] = colors[segment]!;
      color.lerpColors(base, bright, fromLight).toArray(tint.array, i * 6);
      color.lerpColors(base, bright, toLight).toArray(tint.array, i * 6 + 3);
    });
    geometry.instanceCount = glows.length;
    position.needsUpdate = true;
    tint.needsUpdate = true;
    return this.onScreen;
  }

  /** 跳跃范围：以星系为中心、半径单位光年的半透明球（只在 3D，二维布局的距离不是真实距离） */
  setSphere(id: number | undefined, radius: number) {
    this.clearObject(this.sphere);
    this.sphere = undefined;
    const point = id === undefined ? undefined : this.places.get(id);
    if (point && this.mode === '3d') {
      this.sphere = new Mesh(new SphereGeometry(radius, 64, 40), glass());
      this.sphere.renderOrder = ORDER.sphere;
      this.sphere.position.set(point.x, point.y, point.z);
      this.scene.add(this.sphere);
    }
    this.requestRender();
  }

  /** systemNames：放大后显不显示其他星系的名称（选中的、路线上的总会显示） */
  setLabels(labels: LabelLevels, systemNames = true, home: ReadonlySet<number> = new Set()) {
    this.systemNames = systemNames;
    this.home = home;
    this.labels = labels;
    this.labelOf = new Map(labels.system.map((label) => [label.id, label]));
    this.requestRender();
  }

  /** 一直显示名称的星系；名称开关关掉时也显示 */
  setPinned(ids: readonly number[]) {
    this.pinned = ids;
    this.requestRender();
  }

  /** 画面中心处一光年有多少像素 */
  private pixelsPerLightYear(): number {
    if (this.mode === '2d') return this.ortho.zoom;
    const distance = this.controls ? this.camera.position.distanceTo(this.controls.target) : 1;
    return this.height / (2 * distance * Math.tan((FOV / 2) * (Math.PI / 180)));
  }

  /** 3D 里近处的文字先占位置 */
  private nearFirst(labels: readonly MapLabel[]): readonly MapLabel[] {
    if (this.mode === '2d') return labels;
    const eye = this.camera.position;
    const far = (p: MapLabel) => Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
    return [...labels].sort((a, b) => far(a) - far(b));
  }

  /** 文字的浓淡：3D 里比焦点远的逐渐变暗；地标在缩小时淡出 */
  private labelFade(label: MapLabel, level: LabelLevel): number {
    let fade =
      level === 'landmark'
        ? landmarkFade(this.pixelsPerLightYear()) * (1 - 0.5 * this.look.stage.value)
        : 1;
    if (this.mode === '3d' && this.controls) {
      const eye = this.camera.position;
      const far = Math.hypot(label.x - eye.x, label.y - eye.y, label.z - eye.z);
      fade *= distanceFade(far, eye.distanceTo(this.controls.target));
    }
    return fade;
  }

  private textWidth(text: string, level: LabelLevel): number {
    const key = `${level}|${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      this.measure.font = canvasFont(LABEL_FONT[level][0]);
      const shown = level === 'region' ? text.toUpperCase() : text;
      const spacing = LETTER_SPACING[level] * text.length;
      width =
        this.measure.measureText(shown).width +
        spacing +
        (level === 'system' || level === 'note' ? 0 : 8);
      this.widths.set(key, width);
    }
    return width;
  }

  /** 画面里的文字，优先的在前：选中和悬停的、星域、路线上的、地标、星座、其他星系 */
  private *visibleLabels(): Generator<{
    label: MapLabel;
    level: LabelLevel;
    box: LabelBox;
    strong: boolean;
  }> {
    const v = new Vector3();
    const done = new Set<number>();
    const stage = this.look.stage.value;
    /** 已经变成圆：名称固定在圆的下方 */
    const discs = stage > 0.5;
    const entry = (
      label: MapLabel | undefined,
      level: LabelLevel,
      forced = false,
      strong = forced,
    ) => {
      if (!label || !this.project(label, v)) return undefined;
      const places =
        level === 'system'
          ? discs
            ? (['below'] as const)
            : (['below', 'above', 'right'] as const)
          : level === 'note'
            ? (['right'] as const)
            : level === 'landmark'
              ? (['above', 'below', 'right'] as const)
              : this.index.has(label.id)
                ? (['above', 'below'] as const)
                : discs
                  ? (['center', 'above', 'below'] as const)
                  : (['center'] as const);
      // 菱形的角比圆伸得远
      const gap = this.index.has(label.id)
        ? this.radius(label.id) * (level === 'note' ? Math.SQRT2 : 1) +
          between([4, RIM / 2 + (level === 'note' ? 6 : 2)], stage)
        : undefined;
      const clear = discs && level !== 'note';
      const size = { width: this.textWidth(fullText(label), level), height: LABEL_FONT[level][1] };
      return { label, level, strong, box: { x: v.x, y: v.y, ...size, places, forced, gap, clear } };
    };
    const zoom = this.pixelsPerLightYear();
    const hovered = this.points[this.index.get(this.hovered ?? 0) ?? -1];
    if (hovered?.group) {
      done.add(hovered.id);
      const item = entry({ ...hovered, text: hovered.group.name }, hovered.group.level, true);
      if (item) yield item;
    }
    for (const id of new Set([...(this.hovered ? [this.hovered] : []), ...this.pinned])) {
      done.add(id);
      const item = entry(this.labelOf.get(id), 'system', true);
      if (item) yield item;
    }
    const chosen =
      discs && this.note ? this.points[this.index.get(this.chosen?.id ?? 0) ?? -1] : undefined;
    const note = chosen && entry({ ...chosen, text: this.note }, 'note', true);
    if (note) yield note;
    const pinned = entry(this.landmarkAt(this.pinnedLandmark), 'landmark', true);
    if (pinned) yield pinned;
    for (const level of ['region', 'constellation'] as const) {
      const label = this.labels[level].find(({ id }) => this.home.has(id));
      if (!label || done.has(label.id)) continue;
      done.add(label.id);
      const item = entry(label, level, discs && level === 'region', true);
      if (item) yield item;
    }
    for (const label of this.nearFirst(this.labels.region)) {
      const item = done.has(label.id) ? undefined : entry(label, 'region', discs, false);
      if (item) yield item;
    }
    for (const id of zoom >= CONSTELLATION_ZOOM / 2 ? this.path : []) {
      if (done.has(id)) continue;
      done.add(id);
      const item = entry(this.labelOf.get(id), 'system');
      if (item) yield item;
    }
    const systems = zoom >= SYSTEM_ZOOM && this.systemNames ? this.labels.system : [];
    // 变成圆以后，星系的名称先占位置
    for (const label of discs ? systems : []) {
      const item = done.has(label.id) ? undefined : entry(label, 'system');
      done.add(label.id);
      if (item) yield item;
    }
    for (const label of landmarkFade(zoom) ? this.nearFirst(this.landmarks) : []) {
      if (label.id === this.pinnedLandmark) continue;
      const item = entry(label, 'landmark');
      if (item) yield item;
    }
    for (const label of zoom >= CONSTELLATION_ZOOM / 2 ? this.labels.constellation : []) {
      if (zoom < CONSTELLATION_ZOOM && !label.framed) continue;
      const item = done.has(label.id) ? undefined : entry(label, 'constellation');
      if (item) yield item;
    }
    if (this.systemNames && zoom >= SYSTEM_ZOOM / 2) {
      for (const label of this.labels.system) {
        if (!label.member || done.has(label.id)) continue;
        done.add(label.id);
        const item = entry(label, 'system');
        if (item) yield item;
      }
    }
    for (const label of systems) {
      const item = done.has(label.id) ? undefined : entry(label, 'system');
      if (item) yield item;
    }
  }

  /** 画面里每个圆占的位置 */
  private discBoxes() {
    const v = new Vector3();
    return this.points.flatMap((point): LabelArea[] => {
      if (!this.project(point, v)) return [];
      const r = this.radius(point.id) + RIM / 2;
      return [[v.x - r, v.y - r, v.x + r, v.y + r]];
    });
  }

  private drawLabels() {
    const items = [...this.visibleLabels()];
    const seen = new Set<string>();
    const discs = this.look.stage.value > 0.5;
    for (const { index, left, top } of layoutLabels(
      items.map((item) => item.box),
      discs ? MAX_LABELS.discs : MAX_LABELS.dots,
      discs ? this.discBoxes() : [],
    )) {
      const { label, level, strong } = items[index]!;
      const key = `${level}:${label.id}`;
      seen.add(key);
      let node = this.labelNodes.get(key);
      if (!node) {
        node = document.createElement(level === 'system' || level === 'note' ? 'span' : 'button');
        // 每次点的时候再取：换 2D / 3D 后同一个名字在别的位置
        if (level !== 'system' && level !== 'note') {
          node.addEventListener('click', () => {
            if (level === 'landmark') return this.events.onLandmark?.(label.id);
            const now = this.labels[level].find((other) => other.id === label.id);
            if (now) this.zoomTo(now, level);
            this.events.onArea?.(level, label.id);
          });
        }
        this.labelNodes.set(key, node);
        this.overlay.append(node);
      }
      if (node.textContent !== fullText(label)) {
        node.textContent = label.text;
        if (label.security !== undefined) {
          const security = document.createElement('span');
          security.textContent = ` ${securityText(label)}`;
          node.append(security);
        }
      }
      // 颜色随设置变，文字不变时也要更新
      const tag = node.firstElementChild as HTMLElement | null;
      if (tag && label.security !== undefined) tag.style.color = mapSecurityColor(label.security);
      node.className = `map-label map-label-${level}${strong ? ' map-label-strong' : ''}${label.framed ? ' map-label-framed' : ''}`;
      node.style.opacity = strong ? '' : this.labelFade(label, level).toFixed(2);
      node.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    }
    for (const [key, node] of this.labelNodes) {
      if (seen.has(key)) continue;
      node.remove();
      this.labelNodes.delete(key);
    }
  }

  requestRender() {
    this.stale = true;
    this.schedule();
  }

  private schedule() {
    if (this.frame || this.halted || this.disposed) return;
    this.frame = requestAnimationFrame(this.render);
  }

  private render = () => {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.fresh = false;
    this.stepFlight();
    this.zooming.step();
    this.zooming.check();
    const shifting = this.stepMotion();
    const moving = this.stepPulse() || shifting;
    this.camera.updateMatrixWorld();
    this.scaleDashes();
    this.applyStage();
    if (this.stale || shifting) this.drawDiscs();
    this.renderer.render(this.scene, this.camera);
    if (this.stale) {
      this.stale = false;
      this.drawLabels();
      const turn = this.mode === '3d' ? (this.controls?.getAzimuthalAngle() ?? 0) : 0;
      this.events.onTurn?.(Math.round((turn * 180) / Math.PI));
      this.watchCentre();
    }
    if (moving) this.schedule();
  };

  private clearObject(object: Points | LineSegments | LineSegments2 | Mesh | undefined) {
    if (!object) return;
    this.scene.remove(object);
    object.geometry.dispose();
    const paint = object.material as PointsMaterial;
    paint.map?.dispose();
    paint.dispose();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls?.dispose();
    for (const object of [
      this.cloud,
      this.rim,
      ...this.gates,
      ...this.litGates,
      this.rings,
      this.route,
      this.halo,
      this.bridges,
      this.sphere,
      ...this.marks,
      this.markLines,
    ]) {
      this.clearObject(object);
    }
    this.clearObject(this.motionOf?.ghosts?.points);
    this.clearObject(this.pulse?.line);
    this.pulse = undefined;
    this.visibility?.disconnect();
    this.motion?.removeEventListener?.('change', this.motionChanged);
    this.overlay.removeEventListener('contextmenu', this.blockMenu);
    this.container.removeEventListener('wheel', this.wheel, { capture: true });
    this.zooming.dispose();
    this.container.removeEventListener('keydown', this.keyDown);
    this.container.removeEventListener('pointerdown', this.pinch, { capture: true });
    this.detach();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.discs.canvas.remove();
    this.overlay.replaceChildren();
  }
}
