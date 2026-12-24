/**
 * 星图渲染（three.js / WebGL）：约 8000 个点画成一个 Points，连线画成 LineSegments。
 * 2D 和 3D 共用：2D 是禁止旋转的正交俯视，3D 是可旋转的透视相机。
 * 只在画面有变化时渲染一帧（手机省电）；图上有路线时光点一直在动，但文字只在视角或内容变化时重排。
 * 文字是盖在画布上的 HTML，放大后逐级出现，互相重叠的不显示。
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MOUSE,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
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
import { layoutLabels, type LabelBox } from './labelLayout';
import { attachMapPointer, DRAG_THRESHOLD } from './mapPointer';
import {
  pointAt,
  pulseCount,
  pulseDots,
  routePath,
  segmentAt,
  TAIL,
  type RoutePath,
} from './routePulse';

export interface MapPoint {
  id: number;
  x: number;
  y: number;
  z: number;
}

export interface MapLabel {
  id: number;
  text: string;
  x: number;
  y: number;
  z: number;
}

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

export type LabelLevel = keyof LabelLevels;

export interface StarMapEvents {
  onPick: (id: number) => void;
  /** 右键单击或长按；点在空白处时没有 id。`page` 是窗口坐标 */
  onMenu?: (id: number | undefined, page: { x: number; y: number }) => void;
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
};
const PICK_RADIUS = 14;
const FOV = 45;
const FLY_MS = 350;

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

const material = (size: number, ring = false, shape = dot(ring)) =>
  new PointsMaterial({
    size,
    map: shape,
    vertexColors: true,
    sizeAttenuation: false,
    transparent: true,
    alphaTest: 0.3,
    depthTest: false,
  });

export class StarMap {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private ortho = new OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
  private perspective = new PerspectiveCamera(FOV, 1, 0.1, 100000);
  private controls?: OrbitControls;
  private mode: MapMode = '2d';
  private points: MapPoint[] = [];
  private index = new Map<number, number>();
  private cloud?: Points;
  private gates?: LineSegments;
  private rings?: Points;
  private route?: LineSegments2;
  private sphere?: Mesh;
  private marks: Points[] = [];
  private markLines?: LineSegments2;
  private labels: LabelLevels = { region: [], constellation: [], system: [] };
  private labelOf = new Map<number, MapLabel>();
  /** 不管放大到哪一级都显示名称的星系（选中的、路线的起止点）；path 是路线上的其他星系 */
  private pinned: readonly number[] = [];
  private path: readonly number[] = [];
  private hovered?: number;
  private labelNodes = new Map<string, HTMLElement>();
  private widths = new Map<string, number>();
  private measure = document.createElement('canvas').getContext('2d')!;
  private systemNames = true;
  /** 视角或内容变了，文字要重排 */
  private stale = true;
  private pulse?: { dots: Points; path: RoutePath; colors: Color[] };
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

  /** 换布局或换数据：重建点和相机，取景到给定的范围 */
  setData(mode: MapMode, points: MapPoint[], edges: [number, number][], frameOn: MapPoint[]) {
    this.mode = mode;
    this.points = points;
    this.index = new Map(points.map((p, i) => [p.id, i]));
    this.clearObject(this.cloud);
    this.clearObject(this.gates);
    this.setRoute([], []);
    this.setRings([]);
    this.setSphere(undefined, 0);
    this.setGateMarks([]);

    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(points.flatMap((p) => [p.x, p.y, p.z])), 3),
    );
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(points.length * 3), 3));
    this.cloud = new Points(geometry, material(mode === '2d' ? 6 : 4.5));
    this.cloud.renderOrder = 1;
    this.scene.add(this.cloud);

    this.gates = this.lines(
      edges,
      new LineBasicMaterial({ color: 0x6b7688, transparent: true, opacity: 0.35 }),
    );
    this.scene.add(this.gates);
    this.frameOn(frameOn.length ? frameOn : points);
  }

  private lines(pairs: [number, number][], paint: LineBasicMaterial): LineSegments {
    const values: number[] = [];
    for (const [a, b] of pairs) {
      const from = this.points[this.index.get(a) ?? -1];
      const to = this.points[this.index.get(b) ?? -1];
      if (from && to) values.push(from.x, from.y, from.z, to.x, to.y, to.z);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(values), 3));
    return new LineSegments(geometry, paint);
  }

  /** 回到刚打开时的取景 */
  reset() {
    this.frameOn(this.framed);
  }

  private frameOn(points: MapPoint[]) {
    this.framed = points;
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
        0.92 * Math.min((this.width - this.covered) / (size.x || 1), this.height / (size.y || 1));
    } else {
      const fit = Math.max(
        size.x / Math.max((this.width - this.covered) / this.height, 0.6),
        size.z,
        size.y,
      );
      const distance = (fit / 2 / Math.tan((FOV / 2) * (Math.PI / 180))) * 1.05;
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
      controls.minZoom = this.ortho.zoom * 0.5;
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
    const point = this.points[this.index.get(id) ?? -1];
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
    const point = this.points[this.index.get(id) ?? -1];
    const controls = this.controls;
    if (!point || !controls) return;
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

  setColors(colorOf: (id: number) => string) {
    const attribute = this.cloud?.geometry.getAttribute('color') as BufferAttribute | undefined;
    if (!attribute) return;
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
    });
    attribute.needsUpdate = true;
    this.requestRender();
  }

  /** 圈出一些星系（选中、标记、搜索结果、跳跃范围内） */
  setRings(entries: { id: number; color: string; size?: 'big' }[]) {
    this.clearObject(this.rings);
    this.rings = undefined;
    const positions: number[] = [];
    const colors: number[] = [];
    const color = new Color();
    for (const entry of entries) {
      const point = this.points[this.index.get(entry.id) ?? -1];
      if (!point) continue;
      positions.push(point.x, point.y, point.z);
      color.set(entry.color);
      colors.push(color.r, color.g, color.b);
    }
    if (positions.length) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      this.rings = new Points(geometry, material(13, true));
      this.rings.renderOrder = 3;
      this.scene.add(this.rings);
    }
    this.requestRender();
  }

  /** 在星门上做标记：连线靠近 from 的一半加粗，再放一个三角 */
  setGateMarks(marks: readonly GateMark[]) {
    for (const object of [...this.marks, this.markLines]) this.clearObject(object);
    this.marks = [];
    this.markLines = undefined;
    const lines: number[] = [];
    const lineColors: number[] = [];
    const shapes = [triangle, diamond].map((shape) => ({
      shape,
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
      lines.push(...at(0), ...at(0.5));
      lineColors.push(r, g, blue, r, g, blue);
      const target = shapes[other ? 1 : 0]!;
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
      this.markLines.renderOrder = 3;
      this.scene.add(this.markLines);
    }
    for (const { shape, spots, colors } of shapes) {
      if (!spots.length) continue;
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      const points = new Points(geometry, material(15, false, shape()));
      points.renderOrder = 5;
      this.marks.push(points);
      this.scene.add(points);
    }
    this.requestRender();
  }

  /**
   * 按顺序连起一条路线，光点沿着它从起点跑到终点；colors[i] 是第 i 个到下一个的颜色。
   * 导航时给 next：光点只在第 next 个到下一个之间跑。
   */
  setRoute(route: readonly number[], colors: readonly string[], next?: number) {
    this.clearObject(this.route);
    this.route = undefined;
    this.clearObject(this.pulse?.dots);
    this.pulse = undefined;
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
      const paint = new LineMaterial({
        vertexColors: true,
        linewidth: 3,
        depthTest: false,
        transparent: true,
      });
      this.route = new LineSegments2(geometry, paint);
      this.route.renderOrder = 2;
      this.scene.add(this.route);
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
    const count = pulseCount(path.points.length - 1) * TAIL;
    const geometry = new BufferGeometry();
    for (const name of ['position', 'color']) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(count * 3), 3));
    }
    // 叠加混色：越暗的点越看不见，尾巴自然变淡
    const paint = material(11);
    paint.blending = AdditiveBlending;
    paint.alphaTest = 0;
    const dots = new Points(geometry, paint);
    dots.renderOrder = 4;
    dots.frustumCulled = false;
    dots.visible = false;
    this.scene.add(dots);
    this.pulse = {
      dots,
      path,
      colors: tints.map((c) => c.clone().lerp(new Color('#ffffff'), 0.55)),
    };
  }

  /** 把光点挪到现在的位置；返回还要不要继续画下一帧 */
  private stepPulse(): boolean {
    if (!this.pulse) return false;
    const { dots, path, colors } = this.pulse;
    dots.visible = !this.motion?.matches;
    if (!dots.visible) return false;
    const position = dots.geometry.getAttribute('position') as BufferAttribute;
    const tint = dots.geometry.getAttribute('color') as BufferAttribute;
    pulseDots(path, performance.now() / 1000).forEach(({ distance, light }, i) => {
      position.setXYZ(i, ...pointAt(path, distance));
      const color = colors[segmentAt(path, distance)]!;
      tint.setXYZ(i, color.r * light, color.g * light, color.b * light);
    });
    position.needsUpdate = true;
    tint.needsUpdate = true;
    return this.onScreen;
  }

  /** 跳跃范围：以星系为中心、半径单位光年的线框球（只在 3D，二维布局的距离不是真实距离） */
  setSphere(id: number | undefined, radius: number) {
    this.clearObject(this.sphere);
    this.sphere = undefined;
    const point = id === undefined ? undefined : this.points[this.index.get(id) ?? -1];
    if (point && this.mode === '3d') {
      this.sphere = new Mesh(
        new SphereGeometry(radius, 24, 16),
        new MeshBasicMaterial({
          color: 0x35e0ff,
          wireframe: true,
          transparent: true,
          opacity: 0.12,
          depthWrite: false,
        }),
      );
      this.sphere.position.set(point.x, point.y, point.z);
      this.scene.add(this.sphere);
    }
    this.requestRender();
  }

  /** systemNames：放大后显不显示其他星系的名称（选中的、路线上的总会显示） */
  setLabels(labels: LabelLevels, systemNames = true) {
    this.systemNames = systemNames;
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

  private textWidth(text: string, level: LabelLevel): number {
    const key = `${level}|${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      this.measure.font = LABEL_FONT[level][0];
      width = this.measure.measureText(text).width + (level === 'system' ? 0 : 8);
      this.widths.set(key, width);
    }
    return width;
  }

  /** 画面里的文字，优先的在前：选中和悬停的、星域、路线上的、星座、其他星系 */
  private *visibleLabels(): Generator<{
    label: MapLabel;
    level: LabelLevel;
    box: LabelBox;
    strong: boolean;
  }> {
    const v = new Vector3();
    const done = new Set<number>();
    const entry = (label: MapLabel | undefined, level: LabelLevel, forced = false) => {
      if (!label || !this.project(label, v)) return undefined;
      const places =
        level === 'system' ? (['below', 'above', 'right'] as const) : (['center'] as const);
      const size = { width: this.textWidth(label.text, level), height: LABEL_FONT[level][1] };
      return { label, level, strong: forced, box: { x: v.x, y: v.y, ...size, places, forced } };
    };
    const zoom = this.pixelsPerLightYear();
    for (const id of new Set([...(this.hovered ? [this.hovered] : []), ...this.pinned])) {
      done.add(id);
      const item = entry(this.labelOf.get(id), 'system', true);
      if (item) yield item;
    }
    for (const label of this.labels.region) {
      const item = entry(label, 'region');
      if (item) yield item;
    }
    for (const id of zoom >= CONSTELLATION_ZOOM / 2 ? this.path : []) {
      if (done.has(id)) continue;
      done.add(id);
      const item = entry(this.labelOf.get(id), 'system');
      if (item) yield item;
    }
    for (const label of zoom >= CONSTELLATION_ZOOM ? this.labels.constellation : []) {
      const item = entry(label, 'constellation');
      if (item) yield item;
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
        node.textContent = label.text;
        // 每次点的时候再取：换 2D / 3D 后同一个名字在别的位置
        if (level !== 'system') {
          node.addEventListener('click', () => {
            const now = this.labels[level].find((other) => other.id === label.id);
            if (now) this.zoomTo(now, level);
          });
        }
        this.labelNodes.set(key, node);
        this.overlay.append(node);
      }
      if (node.textContent !== label.text) node.textContent = label.text;
      node.className = `map-label map-label-${level}${strong ? ' map-label-strong' : ''}`;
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
      this.renderer.render(this.scene, this.camera);
      if (this.stale) {
        this.stale = false;
        this.drawLabels();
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
      this.gates,
      this.rings,
      this.route,
      this.sphere,
      ...this.marks,
      this.markLines,
    ]) {
      this.clearObject(object);
    }
    this.clearObject(this.pulse?.dots);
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
