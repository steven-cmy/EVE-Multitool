/**
 * 星系内地图渲染（Canvas 2D）。一个星系最多一两百个实体，难点不在数量而在尺度：
 * 同一张图要从整个星系（几十亿公里）放大到一颗卫星旁的空间站，所以投影全程用双精度自己算，
 * 图标和文字直接画在画布上。只在画面有变化时画一帧。
 */
import { bracketUrl } from '@/shared/ui/brackets/icons';
import {
  add,
  cameraAxes,
  clipNear,
  distance,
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
import { planetOf, type BodyKind, type SystemBody } from '../domain/systemBodies';
import { attachMapPointer, DRAG_THRESHOLD } from './mapPointer';

export interface SystemMapEvents {
  onPick: (id: number) => void;
  /** 右键单击或长按；点在空白处时没有 id。`page` 是窗口坐标 */
  onMenu: (id: number | undefined, page: { x: number; y: number }) => void;
  /** 画布上有按下动作 */
  onPress?: () => void;
}

interface Drawn {
  body: SystemBody;
  x: number;
  y: number;
  /** 图标或球体的半径（像素） */
  size: number;
  depth: number;
}

const BACKGROUND = '#05080d';
const PICK_RADIUS = 12;
/** 图标离所属行星不到这么多像素时收起来，放大后再出现 */
const CLUSTER_RADIUS = 16;
const MOON_ORBIT_MIN = 14;
const MIN_DISTANCE = 1e6;
const DEFAULT_PITCH = 0.75;
const FLY_MS = 450;

/** 文字避让时谁先占位置 */
const LABEL_ORDER: BodyKind[] = ['star', 'effect', 'planet', 'gate', 'station', 'belt', 'moon'];

const ICONS: Partial<Record<BodyKind, string>> = {
  planet: bracketUrl('planet'),
  gate: bracketUrl('stargate'),
  station: bracketUrl('station'),
  belt: bracketUrl('asteroidmedium'),
};

/** 恒星颜色按表面温度 */
const starColor = (temperature = 5800): string =>
  temperature > 9000
    ? '#a9c6ff'
    : temperature > 7000
      ? '#e8edff'
      : temperature > 5500
        ? '#fff1c9'
        : temperature > 4000
          ? '#ffc078'
          : '#ff8a5c';

export class SystemMap {
  private canvas = document.createElement('canvas');
  private context = this.canvas.getContext('2d')!;
  private icons = new Map<BodyKind, HTMLImageElement>();
  private camera: Camera = { target: [0, 0, 0], yaw: 0, pitch: DEFAULT_PITCH, distance: 1e13 };
  private view = { width: 1, height: 1 };
  private bodies: SystemBody[] = [];
  private byID = new Map<number, SystemBody>();
  private orbits = new Map<number, Vec3[]>();
  private drawn: Drawn[] = [];
  private hidden: ReadonlySet<BodyKind> = new Set();
  private labels = true;
  private selected?: number;
  private hovered?: number;
  private reference?: number;
  private measured = '';
  private frame = 0;
  private flight?: { from: Camera; to: Camera; start: number };
  private pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  /** 用户动过视角之后，数据陆续到达时不再自动移动 */
  touched = false;
  /** 焦点锁在某个实体上：滚轮朝它缩放，不跟着指针跑，直到平移或回到整个星系 */
  private locked = false;
  private detach: () => void;
  private observer: ResizeObserver;

  constructor(
    private container: HTMLElement,
    private events: SystemMapEvents,
    private colorOf: (body: SystemBody) => string,
  ) {
    const canvas = this.canvas;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    container.prepend(canvas);
    for (const [kind, url] of Object.entries(ICONS)) {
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
    this.detach = attachMapPointer(canvas, {
      press: () => this.events.onPress?.(),
      click: (x, y) => {
        const body = this.pick(x, y);
        if (body) this.events.onPick(body.id);
      },
      doubleClick: (x, y) => {
        const body = this.pick(x, y);
        if (body) this.center(body.id);
      },
      menu: (x, y, page) => this.events.onMenu(this.pick(x, y)?.id, page),
    });
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    container.addEventListener('keydown', this.keyDown);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  // ---------- 数据 ----------

  /** 换数据；`reframe` 为真时重新取景到整个星系 */
  setBodies(bodies: SystemBody[], reframe: boolean) {
    this.bodies = bodies;
    this.byID = new Map(bodies.map((body) => [body.id, body]));
    this.orbits.clear();
    for (const body of bodies) {
      const center =
        body.kind === 'planet'
          ? ([0, 0, 0] as const)
          : body.kind === 'moon'
            ? this.byID.get(body.parentID ?? 0)?.position
            : undefined;
      if (center) this.orbits.set(body.id, orbitPath(center, body.position));
    }
    if (reframe) this.reset(false);
    this.requestDraw();
  }

  setSelected(id: number | undefined, reference: number | undefined, measured: string) {
    this.selected = id;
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

  /** 回到整个星系；`top` 为真时从正上方看，北朝上 */
  reset(top: boolean) {
    this.locked = false;
    this.flyTo({
      target: [0, 0, 0],
      yaw: 0,
      pitch: top ? Math.PI / 2 : DEFAULT_PITCH,
      distance: this.fitDistance(),
    });
  }

  /** 把焦点移到某个实体上，远近不变 */
  center(id: number) {
    const body = this.byID.get(id);
    if (!body) return;
    this.locked = true;
    this.flyTo({ ...this.camera, target: body.position });
  }

  /** 移到某个实体旁边；行星连同它的卫星一起放进画面 */
  focus(id: number) {
    const body = this.byID.get(id);
    if (!body) return;
    this.locked = true;
    if (body.kind === 'star' || body.kind === 'effect') {
      this.flyTo({ ...this.camera, target: body.position, distance: this.fitDistance() });
      return;
    }
    const reach = this.bodies
      .filter((other) => other.parentID === id)
      .map((other) => distance(other.position, body.position));
    const size = Math.max(...reach, (body.radius ?? 0) * 4, body.kind === 'gate' ? 1e9 : 2e7);
    this.flyTo({ ...this.camera, target: body.position, distance: size * 3.6 });
  }

  /** 移动途中又有操作：直接到位，焦点才不会停在半路 */
  private land() {
    if (this.flight) this.camera = this.flight.to;
    this.flight = undefined;
  }

  zoomBy(factor: number) {
    this.land();
    this.camera = { ...this.camera, distance: this.limit(this.camera.distance * factor) };
    this.requestDraw();
  }

  private limit(value: number): number {
    return Math.min(Math.max(value, MIN_DISTANCE), this.fitDistance() * 5);
  }

  private flyTo(to: Camera) {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still || !this.drawn.length) {
      this.flight = undefined;
      this.camera = to;
    } else {
      this.flight = { from: this.camera, to, start: performance.now() };
    }
    this.requestDraw();
  }

  private stepFlight() {
    const flight = this.flight;
    if (!flight) return;
    const t = Math.min(1, (performance.now() - flight.start) / FLY_MS);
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

  /** 以画面上某一点为中心缩放；指着实体时朝实体的真实位置靠近。焦点锁定时朝焦点缩放 */
  private zoomAt(x: number, y: number, factor: number) {
    if (this.locked) return this.zoomBy(factor);
    this.land();
    const next = this.limit(this.camera.distance * factor);
    const f = next / this.camera.distance;
    const under = this.pick(x, y);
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

  private pick(x: number, y: number): SystemBody | undefined {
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
    return best?.body;
  }

  private pointerDown = (event: PointerEvent) => {
    this.canvas.setPointerCapture(event.pointerId);
    if (!this.pointers.size) this.moved = 0;
    this.touched = true;
    this.pointers.set(event.pointerId, this.local(event));
    this.land();
  };

  private pointerMove = (event: PointerEvent) => {
    const now = this.local(event);
    const before = this.pointers.get(event.pointerId);
    if (!before) {
      const id = this.pick(now.x, now.y)?.id;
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
      if (was > 0 && is > 0) this.zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, was / is);
    } else if (event.buttons & 6 || event.shiftKey) {
      this.pan(dx, dy);
    } else {
      this.rotate(dx, dy);
    }
    this.requestDraw();
  };

  private pointerUp = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
  };

  private pointerLeave = () => {
    this.hovered = undefined;
    this.requestDraw();
  };

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    this.touched = true;
    const { x, y } = this.local(event);
    const lines = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
    this.zoomAt(x, y, Math.exp(Math.max(-300, Math.min(300, lines)) * 0.0018));
  };

  private keyDown = (event: KeyboardEvent) => {
    const turn: Record<string, [number, number]> = {
      ArrowLeft: [-20, 0],
      ArrowRight: [20, 0],
      ArrowUp: [0, -20],
      ArrowDown: [0, 20],
    };
    if (turn[event.key]) this.rotate(...turn[event.key]!);
    else if (event.key === '+' || event.key === '=') this.zoomBy(0.75);
    else if (event.key === '-') this.zoomBy(1 / 0.75);
    else return;
    event.preventDefault();
    this.requestDraw();
  };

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
    if (before.width <= 1) this.camera = { ...this.camera, distance: this.fitDistance() };
    this.requestDraw();
  }

  requestDraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.stepFlight();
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
    c.fillStyle = BACKGROUND;
    c.fillRect(0, 0, width, height);
    const project = toCamera(this.camera);
    const focal = focalLength(this.view);
    const near = this.camera.distance * 1e-4;

    const placed = new Map<number, Drawn>();
    for (const body of this.bodies) {
      const p = project(body.position);
      if (p[2] < near) continue;
      const [x, y] = toScreen(p, this.view);
      const actual = ((body.radius ?? 0) * focal) / p[2];
      placed.set(body.id, { body, x, y, size: actual, depth: p[2] });
    }

    c.lineWidth = 1;
    for (const [id, points] of this.orbits) {
      const body = this.byID.get(id)!;
      if (this.hidden.has(body.kind)) continue;
      if (body.kind === 'moon') {
        const planet = placed.get(body.parentID ?? 0);
        const size = distance(body.position, this.byID.get(body.parentID ?? 0)!.position);
        if (!planet || (size * focal) / planet.depth < MOON_ORBIT_MIN) continue;
      }
      const active = id === this.selected || id === this.hovered;
      c.strokeStyle = active
        ? 'rgba(150, 205, 255, 0.85)'
        : body.kind === 'planet'
          ? 'rgba(150, 165, 190, 0.38)'
          : 'rgba(150, 165, 190, 0.22)';
      this.path(points, project);
    }

    this.drawn = [];
    for (const item of placed.values()) {
      const { body, x, y } = item;
      const chosen = body.id === this.selected || body.id === this.reference;
      if (this.hidden.has(body.kind) && !chosen) continue;
      if (x < -item.size - 40 || x > width + item.size + 40) continue;
      if (y < -item.size - 40 || y > height + item.size + 40) continue;
      const anchor = planetOf(body, this.byID) ?? this.byID.get(body.parentID ?? 0);
      const host = anchor && anchor.id !== body.id ? placed.get(anchor.id) : undefined;
      if (
        host &&
        body.kind !== 'planet' &&
        !chosen &&
        Math.hypot(host.x - x, host.y - y) < CLUSTER_RADIUS
      ) {
        continue;
      }
      this.drawn.push(item);
    }
    this.drawn.sort((a, b) => b.depth - a.depth);
    const sun = project([0, 0, 0]);
    for (const item of this.drawn) this.drawBody(item, sun, project(item.body.position));
    this.drawMeasure(project, near);
    this.drawMarks();
    this.drawLabels();
    this.drawCompass();
  }

  private drawBody(item: Drawn, sun: Vec3, at: Vec3) {
    const c = this.context;
    const { body, x, y } = item;
    if (body.kind === 'star' || body.kind === 'effect') {
      const core = Math.max(item.size, body.kind === 'star' ? 5 : 4);
      const color = body.kind === 'star' ? starColor(body.star?.temperature) : this.colorOf(body);
      const glow = c.createRadialGradient(x, y, 0, x, y, core * 3.2);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.28, color);
      glow.addColorStop(0.34, `${color}66`);
      glow.addColorStop(1, `${color}00`);
      c.fillStyle = glow;
      c.beginPath();
      c.arc(x, y, core * 3.2, 0, Math.PI * 2);
      c.fill();
      item.size = core;
      return;
    }
    const icon = this.icons.get(body.kind);
    if ((body.kind === 'planet' && item.size > 7) || (body.kind === 'moon' && item.size > 3)) {
      // 向着恒星的一面亮
      const light = subtract(sun, at);
      const far = length(light) || 1;
      const shift = item.size * 0.65;
      const [lx, ly] = [x + (light[0] / far) * shift, y - (light[1] / far) * shift];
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
    for (const { body, x, y, size } of this.drawn) {
      const chosen = body.id === this.selected;
      if (!chosen && body.id !== this.hovered && body.id !== this.reference) continue;
      c.strokeStyle = chosen ? '#ffffff' : body.id === this.reference ? '#35e0ff' : '#8fb4d9';
      c.lineWidth = chosen ? 1.5 : 1;
      c.beginPath();
      c.arc(x, y, size + 5, 0, Math.PI * 2);
      c.stroke();
    }
  }

  private text(value: string, x: number, y: number, color: string, align: CanvasTextAlign) {
    const c = this.context;
    c.font = '11px system-ui, sans-serif';
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    c.strokeText(value, x, y);
    c.fillStyle = color;
    c.fillText(value, x, y);
  }

  private drawLabels() {
    const rank = ({ body }: Drawn) =>
      body.id === this.selected
        ? -2
        : body.id === this.hovered
          ? -1
          : LABEL_ORDER.indexOf(body.kind);
    const taken: [number, number, number, number][] = [];
    const c = this.context;
    c.font = '11px system-ui, sans-serif';
    for (const item of [...this.drawn].sort((a, b) => rank(a) - rank(b) || a.depth - b.depth)) {
      const active = rank(item) < 0;
      if (!this.labels && !active) continue;
      const wide = c.measureText(item.body.name).width;
      const gap = item.size + 5;
      // 右边放不下时写在左边
      const flip = item.x + gap + wide > this.view.width && item.x - gap - wide > 0;
      const x = flip ? item.x - gap - wide : item.x + gap;
      const box: [number, number, number, number] = [x, item.y - 7, x + wide, item.y + 7];
      if (
        !active &&
        taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])
      ) {
        continue;
      }
      taken.push(box);
      this.text(item.body.name, x, item.y, active ? '#ffffff' : '#aebbd0', 'left');
    }
  }

  /** 左下角的指北针 */
  private drawCompass() {
    const { right, up } = cameraAxes(this.camera);
    const [x, y] = [26, this.view.height - 26];
    const [dx, dy] = [right[2] * 15, -up[2] * 15];
    const c = this.context;
    c.strokeStyle = 'rgba(174, 187, 208, 0.8)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(x - dx, y - dy);
    c.lineTo(x + dx, y + dy);
    c.stroke();
    this.text('N', x + dx * 1.5, y + dy * 1.5, '#aebbd0', 'center');
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.detach();
    this.container.removeEventListener('keydown', this.keyDown);
    this.canvas.remove();
  }
}
