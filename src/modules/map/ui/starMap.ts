/**
 * 星图渲染（three.js / WebGL）：约 8000 个点画成一个 Points，连线画成 LineSegments。
 * 2D 和 3D 共用：2D 是禁止旋转的正交俯视，3D 是可旋转的透视相机。
 * 只在画面有变化时渲染一帧（手机省电）；图上有路线时亮光一直在动，但文字只在视角或内容变化时重排。
 * 文字是盖在画布上的 HTML，放大后逐级出现，互相重叠的不显示。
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
  SphereGeometry,
  TOUCH,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { MapMode } from '@/shared/route/types';
import { distanceFade, landmarkFade, layoutLabels, type LabelBox } from './labelLayout';
import { attachMapPointer, DRAG_THRESHOLD } from './mapPointer';
import { displaySecurity, securityColor } from '@/shared/route/security';
import { arcPoints } from './arc';
import { maxGlows, pointAt, pulseGlows, routePath, type RoutePath } from './routePulse';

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

export type LabelLevel = keyof LabelLevels | 'landmark';

export interface StarMapEvents {
  onPick: (id: number) => void;
  /** 点了地标的名称 */
  onLandmark?: (id: number) => void;
  /** 右键单击或长按；点在空白处时没有 id。`page` 是窗口坐标 */
  onMenu?: (id: number | undefined, page: { x: number; y: number }) => void;
  /** 3D 里视角绕竖轴转了多少度；0 是北朝上 */
  onTurn?: (degrees: number) => void;
  /** 画布上有按下动作 */
  onPress?: () => void;
  /** 左边被面板盖住多少像素，取景时让开 */
  covered?: () => number;
}

/** 超过这个「像素 / 光年」才出现星座名、星系名 */
const CONSTELLATION_ZOOM = 9;
const SYSTEM_ZOOM = 16;
/** 点星座名、移近一个星系时放大到多少 */
const CLOSE_ZOOM = 38;
const MAX_LABELS = 180;
const LABEL_FONT: Record<LabelLevel, [css: string, height: number]> = {
  region: ['600 13px system-ui, sans-serif', 18],
  constellation: ['12px system-ui, sans-serif', 16],
  system: ['11px system-ui, sans-serif', 14],
  landmark: ['italic 12px system-ui, sans-serif', 16],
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
  cloud: 1,
  rings: 3,
  marks: 5,
};
const ROUTE_WIDTH = 3;
const RING_SIZE = 13;
/** 星系点的直径（像素） */
const DOT_SIZE = { '2d': 6, '3d': 4.5 };
/** 连线平时的浓淡；有选中的星座时其他的更暗 */
const GATE_OPACITY = { plain: 0.35, dimmed: 0.2 };
const GATE_COLOR = 0x6b7688;
const LIT_COLOR = '#ffe0a3';
/** 跨星座画短虚线，跨星域画长虚线（像素：线段、间隔） */
const DASH: Record<LinkKind, [dash: number, gap: number] | undefined> = {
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
};
const PICK_RADIUS = 14;
const FOV = 45;
const FLY_MS = 350;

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

/** 每个点的大小是 size 乘以顶点属性 grow */
const material = (size: number, ring = false, shape = dot(ring)) => {
  const paint = new PointsMaterial({
    size,
    map: shape,
    vertexColors: true,
    sizeAttenuation: false,
    transparent: true,
    alphaTest: 0.3,
    depthTest: false,
  });
  paint.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float grow;\n${shader.vertexShader}`.replace(
      'gl_PointSize = size;',
      'gl_PointSize = size * grow;',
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
  private cloud?: Points;
  private gates: LineSegments[] = [];
  private edges: readonly [number, number][] = [];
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
  /** 左边被面板盖住多宽 */
  private covered = 0;
  private observer: ResizeObserver;
  private detach: () => void;
  private framed: MapPoint[] = [];
  /** 3D 里焦点锁在某个星系上：滚轮朝它缩放，不跟着指针跑，直到平移或重新取景 */
  private locked?: Vector3;
  private flight?: { from: Vector3; to: Vector3; start: number };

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
    container.prepend(canvas);
    this.detach = attachMapPointer(canvas, {
      press: () => {
        // 移动途中又有操作：直接到位，焦点才不会停在半路
        if (this.flight) this.flight.start = -Infinity;
        this.stepFlight();
        this.events.onPress?.();
      },
      click: this.pickAt,
      doubleClick: (x, y) => {
        const id = this.pick(x, y);
        if (id === undefined) return;
        if (this.mode === '2d') this.focus(id);
        else this.center(id);
      },
      menu: (x, y, page) => this.events.onMenu?.(this.pick(x, y), page),
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    canvas.addEventListener('pointermove', this.hover);
    canvas.addEventListener('pointerleave', this.unhover);
    overlay.addEventListener('contextmenu', this.blockMenu);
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

  private get camera() {
    return this.mode === '2d' ? this.ortho : this.perspective;
  }

  private hover = (event: PointerEvent) => {
    // 拖动时不找；触屏没有悬停
    if (event.buttons || event.pointerType === 'touch') return;
    const id = this.pick(event.offsetX, event.offsetY);
    if (id === this.hovered) return;
    this.hovered = id;
    this.renderer.domElement.style.cursor = id === undefined ? '' : 'pointer';
    this.requestRender();
  };
  private unhover = () => {
    this.hovered = undefined;
    this.requestRender();
  };
  private blockMenu = (event: Event) => event.preventDefault();
  private motionChanged = () => this.requestRender();

  private pickAt = (x: number, y: number) => {
    const id = this.pick(x, y);
    if (id !== undefined) this.events.onPick(id);
  };

  private pick(x: number, y: number): number | undefined {
    let best: number | undefined;
    let distance = PICK_RADIUS;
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

  /** 画布大小或盖在左边的面板变了：重算画面，中心放在没被面板盖住的那部分 */
  resize() {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    this.covered = Math.min(this.events.covered?.() ?? 0, this.width / 2);
    for (const camera of [this.ortho, this.perspective])
      camera.setViewOffset(this.width, this.height, -this.covered / 2, 0, this.width, this.height);
    this.renderer.setSize(this.width, this.height);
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
  ) {
    this.points = points;
    this.edges = edges;
    this.kindOf = kindOf;
    this.grow.clear();
    if (this.hovered && !points.some((p) => p.id === this.hovered)) this.hovered = undefined;
    this.index = new Map(points.map((p, i) => [p.id, i]));
    this.clearObject(this.cloud);
    for (const lines of this.gates) this.clearObject(lines);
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
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(points.length * 3), 3));
    plainSize(geometry, points.length);
    this.cloud = new Points(geometry, material(DOT_SIZE[this.mode]));
    this.cloud.renderOrder = ORDER.cloud;
    this.scene.add(this.cloud);

    this.gates = LINK_KINDS.map((kind) => {
      const [dashSize, gapSize] = DASH[kind] ?? [];
      const look = { color: GATE_COLOR, transparent: true };
      return this.lines(
        edges.filter(([a, b]) => kindOf(a, b) === kind),
        dashSize
          ? new LineDashedMaterial({ ...look, dashSize, gapSize })
          : new LineBasicMaterial(look),
      );
    });
    for (const lines of this.gates) {
      lines.computeLineDistances();
      this.scene.add(lines);
    }
    this.drawLit();
  }

  /** 这些星系之间的连线变亮，通往外面的只亮靠近它们的一半，其他的变暗；空的恢复原样 */
  setLit(ids: ReadonlySet<number>) {
    this.lit = ids;
    this.drawLit();
  }

  private drawLit() {
    for (const lines of this.litGates) this.clearObject(lines);
    this.litGates = [];
    for (const lines of this.gates) {
      (lines.material as LineBasicMaterial).opacity = this.lit.size
        ? GATE_OPACITY.dimmed
        : GATE_OPACITY.plain;
    }
    const bright = new Color(LIT_COLOR);
    const faded = new Color(BACKGROUND).lerp(new Color(GATE_COLOR), GATE_OPACITY.dimmed);
    // 只选了一个星系时没有“里面”的连线，通往邻居的整条都亮
    const reach = this.lit.size === 1 ? 1 : 0.5;
    for (const kind of this.lit.size ? LINK_KINDS : []) {
      const spots: number[] = [];
      const colors: number[] = [];
      for (const [a, b] of this.edges) {
        const inner = this.lit.has(a);
        if ((!inner && !this.lit.has(b)) || this.kindOf(a, b) !== kind) continue;
        const ends = this.ends([inner ? [a, b] : [b, a]]);
        if (!ends.length) continue;
        const leaving = inner !== this.lit.has(b);
        if (leaving)
          for (let i = 0; i < 3; i++) ends[i + 3] = ends[i]! + (ends[i + 3]! - ends[i]!) * reach;
        spots.push(...ends);
        colors.push(...bright.toArray(), ...(leaving ? faded : bright).toArray());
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
    const { controls } = this;
    if (!controls || this.mode !== '3d') return;
    const offset = this.camera.position.clone().sub(controls.target);
    offset.applyAxisAngle(new Vector3(0, 1, 0), -controls.getAzimuthalAngle());
    this.camera.position.copy(controls.target).add(offset);
    controls.update();
    this.requestRender();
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
    const farthest = area ? this.controls?.minZoom : undefined;
    this.locked = undefined;
    this.flight = undefined;
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    const v = new Vector3();
    for (const p of points) {
      min.min(v.set(p.x, p.y, p.z));
      max.max(v);
    }
    const center = min.clone().add(max).multiplyScalar(0.5);
    const size = max.clone().sub(min);
    this.controls?.dispose();
    const camera = this.camera;
    if (this.mode === '2d') {
      camera.position.set(center.x, center.y, 1000);
      camera.up.set(0, 1, 0);
      this.ortho.zoom =
        0.92 *
        // 上下留出按钮的位置
        Math.min((this.width - this.covered) / (size.x || 1), (this.height * 0.88) / (size.y || 1));
      if (area) this.ortho.zoom = Math.min(this.ortho.zoom, CLOSE_ZOOM * 1.5);
    } else {
      const fit = Math.max(
        size.x / Math.max((this.width - this.covered) / this.height, 0.6),
        size.z,
        size.y,
      );
      const distance = Math.max(4, (fit / 2 / Math.tan((FOV / 2) * (Math.PI / 180))) * 1.05);
      camera.position.set(center.x, center.y + distance * 0.94, center.z + distance * 0.34);
      camera.up.set(0, 1, 0);
    }
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    const controls = new OrbitControls(camera, this.renderer.domElement);
    controls.target.copy(center);
    controls.zoomToCursor = true;
    controls.screenSpacePanning = true;
    if (this.mode === '2d') {
      controls.enableRotate = false;
      controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
      controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN };
      controls.minZoom = farthest ?? this.ortho.zoom * 0.5;
      controls.maxZoom = 400;
    } else {
      controls.minDistance = 2;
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
    controls.update();
    this.controls = controls;
    this.requestRender();
  }

  private lock(target: Vector3 | undefined) {
    this.locked = this.mode === '3d' ? target : undefined;
    if (this.controls) this.controls.zoomToCursor = !this.locked;
  }

  /** 3D：把焦点移到某个星系上，角度和远近不变 */
  center(id: number) {
    const point = this.placeOf(id);
    if (!point || !this.controls) return;
    const to = new Vector3(point.x, point.y, point.z);
    this.lock(to);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.flight = {
      from: this.controls.target.clone(),
      to,
      start: still ? -Infinity : performance.now(),
    };
    this.requestRender();
  }

  private stepFlight() {
    const { flight, controls } = this;
    if (!flight || !controls) return;
    const t = Math.min(1, (performance.now() - flight.start) / FLY_MS);
    const next = flight.from.clone().lerp(flight.to, t * t * (3 - 2 * t));
    this.camera.position.add(next.clone().sub(controls.target));
    controls.target.copy(next);
    controls.update();
    if (t >= 1) this.flight = undefined;
    else this.requestRender();
  }

  /** 现在的远近，换 2D / 3D 后用来保持一样大 */
  get zoom(): number {
    return this.pixelsPerLightYear();
  }

  /** 视角移到某个星系；不给 zoom 时放大到能看见它周围。二维布局里没有的星系不动 */
  focus(id: number, zoom?: number) {
    const point = this.placeOf(id);
    if (point) this.moveTo(point, zoom);
  }

  focusLandmark(id: number, zoom?: number) {
    const point = this.landmarkAt(id);
    if (point) this.moveTo(point, zoom);
  }

  private placeOf = (id: number) => this.places.get(id) ?? this.points[this.index.get(id) ?? -1];
  private landmarkAt = (id: number | undefined) => this.landmarks.find((p) => p.id === id);

  private moveTo(point: MapPoint, zoom?: number) {
    const controls = this.controls;
    if (!controls) return;
    const target = new Vector3(point.x, point.y, point.z);
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '2d') {
      this.ortho.zoom = zoom ?? Math.max(this.ortho.zoom, CLOSE_ZOOM);
      this.ortho.updateProjectionMatrix();
    } else {
      const length = zoom && this.height / (2 * zoom * Math.tan((FOV / 2) * (Math.PI / 180)));
      offset.setLength(length ?? Math.min(offset.length(), 25));
    }
    this.flight = undefined;
    this.lock(target);
    controls.target.copy(target);
    this.camera.position.copy(target).add(offset);
    controls.update();
    this.requestRender();
  }

  /** 点星域名或星座名：移过去并放大到能看见下一级 */
  private zoomTo(label: MapLabel, level: LabelLevel) {
    const controls = this.controls;
    if (!controls) return;
    const target = new Vector3(label.x, label.y, label.z);
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '2d') {
      this.ortho.zoom = Math.max(
        this.ortho.zoom,
        level === 'region' ? CONSTELLATION_ZOOM * 1.4 : CLOSE_ZOOM,
      );
      this.ortho.updateProjectionMatrix();
    } else {
      offset.multiplyScalar(0.4);
    }
    this.flight = undefined;
    this.lock(undefined);
    controls.target.copy(target);
    this.camera.position.copy(target).add(offset);
    controls.update();
    this.requestRender();
  }

  /** sizeOf：点的直径是平常的几倍 */
  setColors(colorOf: (id: number) => string, sizeOf: (id: number) => number = () => 1) {
    const attribute = this.cloud?.geometry.getAttribute('color') as BufferAttribute | undefined;
    if (!attribute) return;
    const grow = this.cloud!.geometry.getAttribute('grow') as BufferAttribute;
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
      const size = sizeOf(point.id);
      grow.setX(i, size);
      if (size !== 1) this.grow.set(point.id, size);
    });
    attribute.needsUpdate = grow.needsUpdate = true;
    this.requestRender();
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

  /** 圈出一些星系（选中、标记、搜索结果、跳跃范围内） */
  setRings(entries: { id: number; color: string }[]) {
    this.clearObject(this.rings);
    this.rings = undefined;
    const positions: number[] = [];
    const colors: number[] = [];
    const sizes: number[] = [];
    const color = new Color();
    for (const entry of entries) {
      const point = this.points[this.index.get(entry.id) ?? -1];
      if (!point) continue;
      positions.push(point.x, point.y, point.z);
      color.set(entry.color);
      colors.push(color.r, color.g, color.b);
      const grow = this.grow.get(entry.id);
      sizes.push(grow ? (grow * DOT_SIZE[this.mode] + 8) / RING_SIZE : 1);
    }
    if (positions.length) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      geometry.setAttribute('grow', new BufferAttribute(new Float32Array(sizes), 1));
      this.rings = new Points(geometry, material(RING_SIZE, true));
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
      { shape: triangle, size: 15 },
      { shape: diamond, size: 15 },
      { shape: cornerTriangle, size: 44 },
      { shape: cornerDiamond, size: 44 },
    ].map((kind) => ({
      ...kind,
      spots: [] as number[],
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
      target.spots.push(...at(0.25));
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
    for (const { shape, size, spots, colors } of shapes) {
      if (!spots.length) continue;
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      plainSize(geometry, spots.length / 3);
      const points = new Points(geometry, material(size, false, shape()));
      points.renderOrder = ORDER.marks;
      this.marks.push(points);
      this.scene.add(points);
    }
    this.requestRender();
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
        material(this.mode === '2d' ? 11 : 9),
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
      colors: tints.map((c) => [c, c.clone().lerp(new Color('#ffffff'), 0.75)]),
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
    let fade = level === 'landmark' ? landmarkFade(this.pixelsPerLightYear()) : 1;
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
      this.measure.font = LABEL_FONT[level][0];
      const shown = level === 'region' ? text.toUpperCase() : text;
      const spacing = LETTER_SPACING[level] * text.length;
      width = this.measure.measureText(shown).width + spacing + (level === 'system' ? 0 : 8);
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
    const entry = (
      label: MapLabel | undefined,
      level: LabelLevel,
      forced = false,
      strong = forced,
    ) => {
      if (!label || !this.project(label, v)) return undefined;
      const places =
        level === 'system'
          ? (['below', 'above', 'right'] as const)
          : level === 'landmark'
            ? (['above', 'below', 'right'] as const)
            : this.index.has(label.id)
              ? (['above', 'below'] as const)
              : (['center'] as const);
      const grow = this.grow.get(label.id);
      const gap = grow && (grow * DOT_SIZE[this.mode]) / 2 + 3;
      const size = { width: this.textWidth(fullText(label), level), height: LABEL_FONT[level][1] };
      return { label, level, strong, box: { x: v.x, y: v.y, ...size, places, forced, gap } };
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
    const pinned = entry(this.landmarkAt(this.pinnedLandmark), 'landmark', true);
    if (pinned) yield pinned;
    for (const level of ['region', 'constellation'] as const) {
      const label = this.labels[level].find(({ id }) => this.home.has(id));
      if (!label || done.has(label.id)) continue;
      done.add(label.id);
      const item = entry(label, level, false, true);
      if (item) yield item;
    }
    for (const label of this.nearFirst(this.labels.region)) {
      const item = done.has(label.id) ? undefined : entry(label, 'region');
      if (item) yield item;
    }
    for (const id of zoom >= CONSTELLATION_ZOOM / 2 ? this.path : []) {
      if (done.has(id)) continue;
      done.add(id);
      const item = entry(this.labelOf.get(id), 'system');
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
    for (const label of zoom >= SYSTEM_ZOOM && this.systemNames ? this.labels.system : []) {
      const item = done.has(label.id) ? undefined : entry(label, 'system');
      if (item) yield item;
    }
  }

  private drawLabels() {
    const items = [...this.visibleLabels()];
    const seen = new Set<string>();
    for (const { index, left, top } of layoutLabels(
      items.map((item) => item.box),
      MAX_LABELS,
    )) {
      const { label, level, strong } = items[index]!;
      const key = `${level}:${label.id}`;
      seen.add(key);
      let node = this.labelNodes.get(key);
      if (!node) {
        node = document.createElement(level === 'system' ? 'span' : 'button');
        // 每次点的时候再取：换 2D / 3D 后同一个名字在别的位置
        if (level !== 'system') {
          node.addEventListener('click', () => {
            if (level === 'landmark') return this.events.onLandmark?.(label.id);
            const now = this.labels[level].find((other) => other.id === label.id);
            if (now) this.zoomTo(now, level);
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
          security.style.color = securityColor(label.security);
          node.append(security);
        }
      }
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
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.stepFlight();
      const moving = this.stepPulse();
      this.camera.updateMatrixWorld();
      this.scaleDashes();
      this.renderer.render(this.scene, this.camera);
      if (this.stale) {
        this.stale = false;
        this.drawLabels();
        const turn = this.mode === '3d' ? (this.controls?.getAzimuthalAngle() ?? 0) : 0;
        this.events.onTurn?.(Math.round((turn * 180) / Math.PI));
      }
      if (moving) this.schedule();
    });
  }

  private clearObject(object: Points | LineSegments | LineSegments2 | Mesh | undefined) {
    if (!object) return;
    this.scene.remove(object);
    object.geometry.dispose();
    const paint = object.material as PointsMaterial;
    paint.map?.dispose();
    paint.dispose();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls?.dispose();
    for (const object of [
      this.cloud,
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
    this.clearObject(this.pulse?.line);
    this.pulse = undefined;
    this.visibility?.disconnect();
    this.motion?.removeEventListener?.('change', this.motionChanged);
    this.overlay.removeEventListener('contextmenu', this.blockMenu);
    this.detach();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.overlay.replaceChildren();
  }
}
