/**
 * 围着原点看的 3D 画面：左键旋转、滚轮缩放（向下滚是放大）、双击复位、方向键和加减号。
 * 手感和舰船预览一致。画面一直在动时每秒约 30 帧，看不见画布时停下。
 */
import {
  MathUtils,
  PerspectiveCamera,
  Scene,
  Spherical,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { KEY_TURN, mapKey } from '@/shared/orbit/keys';
import { attachMapPointer } from '@/shared/orbit/pointer';
import { type Angles, Glide, Spin } from '../spin';
import { isNotch } from '@/shared/orbit/zoom';
import { UnsupportedError } from '../unsupported';

const FOV = 30;
const FRAME_MS = 33;
const TURN_MS = 450;
const ORIGIN = new Vector3();

export interface OrbitLimits {
  home: Spherical;
  /** 最近、最远 */
  distance: [number, number];
  /** 从默认角度最多转开多少弧度；不写就随便转 */
  swing?: number;
  /** 右键拖动能不能挪画面 */
  slide?: boolean;
}

export abstract class OrbitView {
  protected readonly renderer: WebGLRenderer;
  protected readonly scene = new Scene();
  protected readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 1000);
  /** 秒；系统设置了减少动态效果时停在 0 */
  protected readonly time = { value: 0 };
  private readonly controls: OrbitControls;
  private limits!: OrbitLimits;
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly spin = new Spin();
  private readonly glide = new Glide();
  private readonly detach: () => void;
  private readonly resize: ResizeObserver;
  private readonly seen: IntersectionObserver;
  private turn?: { from: Spherical; to: Spherical; start: number };
  private wheelSpeed = 0;
  /** 右键拖动把画面挪开多少（半个画面是 1）；恒星离开中心，光晕才会跟着变 */
  private readonly shift = new Vector2();
  private grabbed?: { x: number; y: number };
  private visible = true;
  private stale = true;
  private frame = 0;
  private lastFrame = 0;

  constructor(
    private readonly host: HTMLElement,
    private readonly onLost: () => void,
  ) {
    try {
      this.renderer = new WebGLRenderer({ antialias: false, alpha: false });
    } catch (error) {
      throw new UnsupportedError(error instanceof Error ? error.message : String(error));
    }
    const canvas = this.renderer.domElement;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    canvas.addEventListener('webglcontextlost', this.lost);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = false;
    this.controls.addEventListener('start', () => (this.turn = undefined));
    this.controls.addEventListener('change', () => {
      this.spin.drag(this.angles(), performance.now());
      this.invalidate();
    });
    this.controls.addEventListener('end', () => {
      if (this.still) this.spin.stop();
      else this.spin.release(performance.now());
      this.invalidate();
    });
    host.addEventListener('wheel', this.wheel, { capture: true, passive: false });
    host.addEventListener('pointerdown', this.press, { capture: true });
    host.addEventListener('keydown', this.keyDown);
    canvas.addEventListener('pointerdown', this.grab);
    canvas.addEventListener('pointermove', this.slide);
    canvas.addEventListener('pointerup', this.drop);
    canvas.addEventListener('pointercancel', this.drop);
    canvas.addEventListener('contextmenu', this.noMenu);
    this.detach = attachMapPointer(canvas, {
      click: (x, y) => this.clicked(x, y),
      doubleClick: () => this.home(),
      menu: () => {},
    });
    this.resize = new ResizeObserver(() => this.fit());
    this.seen = new IntersectionObserver((entries) => {
      this.visible = entries[entries.length - 1]?.isIntersecting ?? true;
      this.invalidate();
    });
  }

  /** 画面搭好以后开始显示 */
  protected start(limits: OrbitLimits): void {
    this.limits = limits;
    const { controls } = this;
    [controls.minDistance, controls.maxDistance] = limits.distance;
    if (limits.swing !== undefined) {
      const { theta, phi } = limits.home;
      controls.minAzimuthAngle = theta - limits.swing;
      controls.maxAzimuthAngle = theta + limits.swing;
      controls.minPolarAngle = Math.max(0, phi - limits.swing);
      controls.maxPolarAngle = Math.min(Math.PI, phi + limits.swing);
    }
    this.host.append(this.renderer.domElement);
    this.fit();
    this.place(this.homeView());
    this.resize.observe(this.host);
    this.seen.observe(this.host);
  }

  /** 画一帧 */
  protected abstract render(): void;

  protected abstract resized(width: number, height: number): void;

  /** 点了画面，坐标相对画布左上角 */
  protected clicked(_x: number, _y: number): void {}

  /** 每帧之前：跟着镜头改的东西 */
  protected prepare(): void {}

  home(): void {
    this.moveTo(0, 0);
    this.spin.stop();
    this.glide.stop();
    const to = this.homeView();
    if (this.still) {
      this.place(to);
      return;
    }
    const from = this.view();
    // 走近的一边
    to.theta =
      from.theta +
      MathUtils.euclideanModulo(to.theta - from.theta + Math.PI, 2 * Math.PI) -
      Math.PI;
    this.turn = { from, to, start: performance.now() };
    this.invalidate();
  }

  /** 立刻转到正对面，默认角度也跟着换 */
  protected turnAround(): void {
    const opposite = (at: Spherical) =>
      new Spherical(at.radius, Math.PI - at.phi, at.theta + Math.PI);
    this.turn = undefined;
    this.spin.stop();
    this.limits.home = opposite(this.limits.home);
    this.place(opposite(this.view()));
  }

  /** 窄画面按宽度留边 */
  private homeView(): Spherical {
    const view = this.limits.home.clone();
    view.radius = MathUtils.clamp(
      view.radius / Math.min(1, this.camera.aspect),
      ...this.limits.distance,
    );
    return view;
  }

  private view(): Spherical {
    return new Spherical().setFromVector3(this.camera.position);
  }

  private angles(): Angles {
    return [this.controls.getAzimuthalAngle(), this.controls.getPolarAngle()];
  }

  private place(view: Spherical): void {
    this.controls.target.copy(ORIGIN);
    this.camera.position.setFromSpherical(view.clone().makeSafe());
    this.controls.update();
    this.invalidate();
  }

  private zoom(by: number): void {
    const view = this.view();
    view.radius = MathUtils.clamp(view.radius * by, ...this.limits.distance);
    this.place(view);
  }

  private readonly wheel = (event: WheelEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    this.turn = undefined;
    // 触控板的双指缩放带 ctrlKey，方向和滚轮相反
    this.wheelSpeed = event.ctrlKey ? 0.01 : -0.001;
    if (this.still || event.ctrlKey || !isNotch(event))
      this.zoom(Math.exp(event.deltaY * this.wheelSpeed));
    else this.glide.push(event.deltaY, performance.now());
    this.invalidate();
  };

  private readonly noMenu = (event: Event): void => event.preventDefault();
  private readonly grab = (event: PointerEvent): void => {
    if (event.button !== 2 || !this.limits.slide) return;
    this.grabbed = { x: event.clientX, y: event.clientY };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };
  private readonly slide = (event: PointerEvent): void => {
    if (!this.grabbed) return;
    const { clientWidth, clientHeight } = this.host;
    const move = (now: number, before: number, size: number) => ((now - before) / size) * 2;
    this.moveTo(
      this.shift.x + move(event.clientX, this.grabbed.x, clientWidth),
      this.shift.y - move(event.clientY, this.grabbed.y, clientHeight),
    );
    this.grabbed = { x: event.clientX, y: event.clientY };
  };
  private readonly drop = (): void => (this.grabbed = undefined);

  protected moveTo(x: number, y: number): void {
    this.shift.set(MathUtils.clamp(x, -1.4, 1.4), MathUtils.clamp(y, -1.4, 1.4));
    this.project();
    this.invalidate();
  }

  private project(): void {
    const { camera, shift } = this;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8]! -= shift.x;
    camera.projectionMatrix.elements[9]! -= shift.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  private readonly press = (): void => {
    this.glide.stop();
    this.spin.hold(this.angles(), performance.now());
  };

  private readonly keyDown = (event: KeyboardEvent): void => {
    const key = mapKey(event);
    if (!key) return;
    event.preventDefault();
    this.turn = undefined;
    if ('zoom' in key) {
      this.zoom(key.zoom);
      return;
    }
    const view = this.view();
    view.theta -= key.move[0] * KEY_TURN * 0.006;
    view.phi -= key.move[1] * KEY_TURN * 0.006;
    this.place(view);
  };

  private fit(): void {
    const { clientWidth, clientHeight } = this.host;
    if (clientWidth === 0 || clientHeight === 0) return;
    const before = Math.min(1, this.camera.aspect);
    this.camera.aspect = clientWidth / clientHeight;
    this.project();
    this.renderer.setSize(clientWidth, clientHeight);
    this.resized(clientWidth, clientHeight);
    // 进出全屏后宽窄变了，天体占的宽度不变
    const away = before / Math.min(1, this.camera.aspect);
    if (away !== 1 && this.camera.position.lengthSq() > 0) this.zoom(away);
    this.invalidate();
  }

  protected readonly invalidate = (): void => {
    this.stale = true;
    if (this.visible) this.frame ||= requestAnimationFrame(this.draw);
  };

  private readonly draw = (now: number): void => {
    this.frame = 0;
    if (!this.visible) return;
    if (this.turn) {
      const { from, to, start } = this.turn;
      const t = MathUtils.clamp((now - start) / TURN_MS, 0, 1);
      const eased = t * t * (3 - 2 * t);
      if (t === 1) this.turn = undefined;
      this.place(
        new Spherical(
          MathUtils.lerp(from.radius, to.radius, eased),
          MathUtils.lerp(from.phi, to.phi, eased),
          MathUtils.lerp(from.theta, to.theta, eased),
        ),
      );
    }
    if (this.spin.moving) {
      const [theta, phi] = this.spin.step(now);
      const view = this.view();
      view.theta += theta;
      view.phi += phi;
      this.place(view);
    }
    if (this.glide.moving) this.zoom(Math.exp(this.glide.step(now) * this.wheelSpeed));
    if (this.stale || now - this.lastFrame >= FRAME_MS) {
      this.stale = Boolean(this.turn) || this.spin.moving || this.glide.moving;
      this.lastFrame = now;
      if (!this.still) this.time.value = now / 1000;
      this.prepare();
      this.render();
    }
    if (this.stale || !this.still) this.frame ||= requestAnimationFrame(this.draw);
  };

  private readonly lost = (event: Event): void => {
    event.preventDefault();
    this.onLost();
  };

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.visible = false;
    this.detach();
    this.host.removeEventListener('wheel', this.wheel, { capture: true });
    this.host.removeEventListener('pointerdown', this.press, { capture: true });
    this.host.removeEventListener('keydown', this.keyDown);
    this.resize.disconnect();
    this.seen.disconnect();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.lost);
    // 整个上下文一起释放，贴图和网格不用逐个删
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
