/**
 * 星图渲染（three.js / WebGL）：约 8000 个点画成一个 Points，连线画成 LineSegments。
 * 2D 和 3D 共用：2D 是禁止旋转的正交俯视，3D 是可旋转的透视相机。
 * 只在画面有变化时渲染一帧（手机省电）。文字是盖在画布上的 HTML，按缩放级别换层。
 */
import {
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
import { attachMapPointer, DRAG_THRESHOLD } from './mapPointer';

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

export interface LabelLevels {
  region: MapLabel[];
  constellation: MapLabel[];
  system: MapLabel[];
}

export type LabelLevel = keyof LabelLevels;

export interface StarMapEvents {
  onPick: (id: number) => void;
  /** 3D 里右键单击或长按；点在空白处时没有 id。`page` 是窗口坐标 */
  onMenu?: (id: number | undefined, page: { x: number; y: number }) => void;
  /** 画布上有按下动作 */
  onPress?: () => void;
  onLevel?: (level: LabelLevel) => void;
}

/** 超过这个「像素 / 光年」换到下一级文字 */
const CONSTELLATION_ZOOM = 9;
const SYSTEM_ZOOM = 32;
const MAX_LABELS = 140;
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

const material = (size: number, ring = false) =>
  new PointsMaterial({
    size,
    map: dot(ring),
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
  private labels: LabelLevels = { region: [], constellation: [], system: [] };
  private level?: LabelLevel;
  private frame = 0;
  private width = 1;
  private height = 1;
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
        if (this.mode === '2d') return this.pickAt(x, y);
        const id = this.pick(x, y);
        if (id !== undefined) this.center(id);
      },
      menu: (x, y, page) => {
        if (this.mode === '2d') this.pickAt(x, y);
        else this.events.onMenu?.(this.pick(x, y), page);
      },
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  private get camera() {
    return this.mode === '2d' ? this.ortho : this.perspective;
  }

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

  private resize() {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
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
    this.setRoute([]);
    this.setRings([]);
    this.setSphere(undefined, 0);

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
      this.ortho.zoom = 0.92 * Math.min(this.width / (size.x || 1), this.height / (size.y || 1));
    } else {
      const fit = Math.max(size.x / Math.max(this.width / this.height, 0.6), size.z, size.y);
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

  /** 视角移到某个星系并放大到能看见它周围 */
  focus(id: number) {
    const point = this.points[this.index.get(id) ?? -1];
    const controls = this.controls;
    if (!point || !controls) return;
    const target = new Vector3(point.x, point.y, point.z);
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '2d') {
      this.ortho.zoom = Math.max(this.ortho.zoom, SYSTEM_ZOOM * 1.2);
      this.ortho.updateProjectionMatrix();
    } else {
      offset.setLength(Math.min(offset.length(), 25));
    }
    this.flight = undefined;
    this.lock(target);
    controls.target.copy(target);
    this.camera.position.copy(target).add(offset);
    controls.update();
    this.requestRender();
  }

  /** 按标签放大一级 */
  zoomTo(label: MapLabel) {
    const controls = this.controls;
    if (!controls) return;
    const target = new Vector3(label.x, label.y, label.z);
    const offset = this.camera.position.clone().sub(controls.target);
    if (this.mode === '2d') {
      this.ortho.zoom =
        this.level === 'region'
          ? CONSTELLATION_ZOOM * 1.4
          : Math.max(this.ortho.zoom, SYSTEM_ZOOM * 1.2);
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

  /** 按顺序连起一条路线 */
  setRoute(ids: number[], color = '#35e0ff') {
    this.clearObject(this.route);
    this.route = undefined;
    if (ids.length > 1) {
      const pairs = ids.slice(1).map((id, i) => [ids[i]!, id] as [number, number]);
      // WebGL 的普通线只有 1 像素，路线用加宽线
      const thin = this.lines(pairs, new LineBasicMaterial());
      const geometry = new LineSegmentsGeometry().setPositions(
        thin.geometry.getAttribute('position').array as Float32Array,
      );
      thin.geometry.dispose();
      (thin.material as LineBasicMaterial).dispose();
      const paint = new LineMaterial({ color, linewidth: 3, depthTest: false, transparent: true });
      this.route = new LineSegments2(geometry, paint);
      this.route.renderOrder = 2;
      this.scene.add(this.route);
    }
    this.requestRender();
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

  setLabels(labels: LabelLevels) {
    this.labels = labels;
    this.requestRender();
  }

  /** 画面中心处一光年有多少像素 */
  private pixelsPerLightYear(): number {
    if (this.mode === '2d') return this.ortho.zoom;
    const distance = this.controls ? this.camera.position.distanceTo(this.controls.target) : 1;
    return this.height / (2 * distance * Math.tan((FOV / 2) * (Math.PI / 180)));
  }

  private drawLabels() {
    const zoom = this.pixelsPerLightYear();
    const level: LabelLevel =
      zoom >= SYSTEM_ZOOM ? 'system' : zoom >= CONSTELLATION_ZOOM ? 'constellation' : 'region';
    if (level !== this.level) {
      this.level = level;
      this.events.onLevel?.(level);
    }
    const v = new Vector3();
    const taken = new Set<string>();
    const nodes: HTMLElement[] = [];
    for (const label of this.labels[level]) {
      if (nodes.length >= MAX_LABELS) break;
      if (!this.project(label, v)) continue;
      const cell = `${Math.round(v.x / 70)}:${Math.round(v.y / 18)}`;
      if (taken.has(cell)) continue;
      taken.add(cell);
      const node = document.createElement(level === 'system' ? 'span' : 'button');
      node.className = `map-label map-label-${level}`;
      node.textContent = label.text;
      node.style.transform = `translate(${v.x}px, ${v.y}px) translate(-50%, ${level === 'system' ? '6px' : '-50%'})`;
      if (level !== 'system') node.addEventListener('click', () => this.zoomTo(label));
      nodes.push(node);
    }
    this.overlay.replaceChildren(...nodes);
  }

  requestRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.stepFlight();
      this.camera.updateMatrixWorld();
      this.renderer.render(this.scene, this.camera);
      this.drawLabels();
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
    for (const object of [this.cloud, this.gates, this.rings, this.route, this.sphere]) {
      this.clearObject(object);
    }
    this.detach();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.overlay.replaceChildren();
  }
}
