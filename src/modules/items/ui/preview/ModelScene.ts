/**
 * 舰船的 3D 预览（three.js / WebGL）。拖动旋转、滚轮缩放、双击复位。
 * 画面有变化才重画；船上有会闪的航行灯时每秒画约 30 帧，看不见画布时停下。
 */
import {
  ACESFilmicToneMapping,
  BufferAttribute,
  BufferGeometry,
  CompressedTexture,
  type CompressedPixelFormat,
  DirectionalLight,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  type Matrix4,
  MathUtils,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Points,
  Raycaster,
  RED_GREEN_RGTC2_Format,
  RED_RGTC1_Format,
  RepeatWrapping,
  RGBA_BPTC_Format,
  RGBA_S3TC_DXT1_Format,
  RGBA_S3TC_DXT5_Format,
  Scene,
  Sphere,
  Spherical,
  type Texture,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BlockFormat, DdsImage } from './dds';
import {
  decalMaterial,
  hullMaterial,
  lightMaterial,
  type MarkKind,
  markMaterial,
  markTexture,
  placementMatrix,
} from './materials';
import type { ModelData } from './modelApi';
import { studio } from './studio';

const GL_FORMAT: Record<BlockFormat, CompressedPixelFormat> = {
  bc1: RGBA_S3TC_DXT1_Format,
  bc3: RGBA_S3TC_DXT5_Format,
  bc4: RED_RGTC1_Format,
  bc5: RED_GREEN_RGTC2_Format,
  bc7: RGBA_BPTC_Format,
};
const EXTENSION: Record<BlockFormat, string> = {
  bc1: 'WEBGL_compressed_texture_s3tc',
  bc3: 'WEBGL_compressed_texture_s3tc',
  bc4: 'EXT_texture_compression_rgtc',
  bc5: 'EXT_texture_compression_rgtc',
  bc7: 'EXT_texture_compression_bptc',
};

/** 默认视角：左前方略偏上，和官方渲染图接近 */
const HOME = { azimuth: 28, elevation: 20 };
const FOV = 30;
/** 闪灯时每帧至少隔多久 */
const BLINK_FRAME_MS = 33;
const TURN_MS = 450;

/** 一处标记：位置、朝外的方向和大小 */
interface Spot {
  at: Vector3;
  facing: Vector3;
  size: number;
}

/** 显卡或浏览器画不了；页面改用官方渲染图 */
export class UnsupportedError extends Error {}

export class ModelScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 1000);
  private readonly controls: OrbitControls;
  private readonly environment: WebGLRenderTarget;
  private readonly bounds = new Sphere();
  private readonly marks = new Map<MarkKind, { group: Group; spots: Spot[] }>();
  private readonly lights = lightMaterial();
  private readonly resize: ResizeObserver;
  private readonly seen: IntersectionObserver;
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private blinking = false;
  private visible = true;
  private frame = 0;
  private lastFrame = 0;
  private stale = true;
  private turn?: { from: Spherical; to: Spherical; target: [Vector3, Vector3]; start: number };

  constructor(
    private readonly host: HTMLElement,
    data: ModelData,
    private readonly onLost: () => void,
  ) {
    try {
      this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    } catch (error) {
      throw new UnsupportedError(error instanceof Error ? error.message : String(error));
    }
    const { renderer } = this;
    for (const image of data.textures.values()) {
      if (!renderer.extensions.has(EXTENSION[image.format])) {
        this.renderer.dispose();
        throw new UnsupportedError(`missing ${EXTENSION[image.format]}`);
      }
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.domElement.addEventListener('webglcontextlost', this.lost);
    renderer.domElement.addEventListener('dblclick', this.home);
    host.append(renderer.domElement);

    const pmrem = new PMREMGenerator(renderer);
    const room = studio();
    this.environment = pmrem.fromScene(room.scene, 0.02);
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.7;
    const sun = new DirectionalLight(0xffffff, 2.5);
    // 灯跟着镜头，转到哪一面都看得清
    sun.position.set(-0.6, 1, 0.5);
    this.camera.add(sun, sun.target);
    sun.target.position.set(0, 0, -1);
    this.scene.add(this.camera);

    this.build(data);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = false;
    this.controls.minDistance = this.bounds.radius * 0.35;
    this.controls.maxDistance = this.bounds.radius * 8;
    this.controls.addEventListener('start', () => (this.turn = undefined));
    this.controls.addEventListener('change', this.invalidate);
    this.camera.near = this.bounds.radius / 100;
    this.camera.far = this.bounds.radius * 12;

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.seen = new IntersectionObserver((entries) => {
      // 一次可能送来几条，最后一条才是现在的
      this.visible = entries[entries.length - 1]?.isIntersecting ?? true;
      this.invalidate();
    });
    this.seen.observe(host);
    this.fit();
    this.place(this.homeView(), this.bounds.center);
  }

  private build(data: ModelData): void {
    const { recipe } = data;
    const { vertices, indices } = recipe.geometry;
    const textures = new Map<string, Texture>();
    const lookup = (path: string | undefined) => {
      const image = path && data.textures.get(path);
      if (!path || !image) return undefined;
      const made = textures.get(path) ?? this.texture(image);
      textures.set(path, made);
      return made;
    };

    let offset = 0;
    const floats = (size: number) => {
      const part = new BufferAttribute(
        new Float32Array(data.geometry, offset, vertices * size),
        size,
      );
      offset += part.array.byteLength;
      return part;
    };
    const attributes = {
      position: floats(3),
      normal: floats(3),
      tangentDir: floats(4),
      uv: floats(2),
    };
    const share = (index: BufferAttribute) => {
      const geometry = new BufferGeometry();
      for (const [name, value] of Object.entries(attributes)) geometry.setAttribute(name, value);
      return geometry.setIndex(index);
    };

    const hull = share(new BufferAttribute(new Uint32Array(data.geometry, offset, indices), 1));
    hull.computeBoundingBox();
    hull.boundingBox!.getBoundingSphere(this.bounds);
    const materials: Material[] = [];
    for (const area of recipe.areas) {
      for (const range of recipe.geometry.areas.slice(area.index, area.index + area.count)) {
        hull.addGroup(range.start * 3, range.count * 3, materials.length);
      }
      materials.push(hullMaterial(area, lookup));
    }
    const ship = new Mesh(hull, materials);
    this.scene.add(ship);

    const base = recipe.areas[0]!;
    for (const decal of recipe.decals) {
      const geometry = share(new BufferAttribute(Uint32Array.from(decal.indices), 1));
      if (decal.kind === 'killmark') {
        this.addMark('killmark', geometry, decalSpot(decal, attributes), decal);
      } else {
        const mesh = new Mesh(geometry, decalMaterial(decal, base, lookup));
        mesh.renderOrder = 1;
        this.scene.add(mesh);
      }
    }
    for (const banner of recipe.banners) {
      const matrix = placementMatrix(banner);
      const spot: Spot = {
        at: new Vector3().setFromMatrixPosition(matrix),
        facing: openSide(ship, matrix),
        size: Math.max(banner.scaling[0], banner.scaling[1]),
      };
      this.addMark(banner.kind, new PlaneGeometry(1, 1).applyMatrix4(matrix), spot);
    }
    this.addLights(recipe.lights);
  }

  private texture(image: DdsImage): Texture {
    const texture = new CompressedTexture(
      image.mipmaps,
      image.width,
      image.height,
      GL_FORMAT[image.format],
    );
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = image.mipmaps.length > 1 ? LinearMipmapLinearFilter : LinearFilter;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  }

  private addMark(
    kind: MarkKind,
    geometry: BufferGeometry,
    spot: Spot,
    decal?: ModelData['recipe']['decals'][number],
  ): void {
    let entry = this.marks.get(kind);
    if (!entry) {
      entry = { group: new Group(), spots: [] };
      entry.group.visible = false;
      entry.group.userData.map = markTexture(kind);
      this.marks.set(kind, entry);
      this.scene.add(entry.group);
    }
    for (const hidden of [true, false]) {
      const mesh = new Mesh(geometry, markMaterial(kind, entry.group.userData.map, hidden, decal));
      mesh.renderOrder = hidden ? 3 : 4;
      entry.group.add(mesh);
    }
    entry.spots.push(spot);
  }

  private addLights(lights: ModelData['recipe']['lights']): void {
    if (lights.length === 0) return;
    const geometry = new BufferGeometry();
    const fill = (name: string, size: number, values: number[]) =>
      geometry.setAttribute(name, new BufferAttribute(Float32Array.from(values), size));
    fill(
      'position',
      3,
      lights.flatMap((light) => light.position),
    );
    fill(
      'tint',
      3,
      lights.flatMap((light) => light.color),
    );
    fill(
      'blink',
      4,
      lights.flatMap((light) => [
        // 系统设置了减少动态效果时不闪
        this.still ? 0 : light.blinkRate,
        light.blinkPhase,
        light.minScale,
        light.maxScale,
      ]),
    );
    this.blinking = !this.still && lights.some((light) => light.blinkRate > 0);
    const points = new Points(geometry, this.lights);
    points.frustumCulled = false;
    points.renderOrder = 2;
    this.scene.add(points);
  }

  /** 每种标记有几处 */
  counts(): Partial<Record<MarkKind, number>> {
    return Object.fromEntries([...this.marks].map(([kind, entry]) => [kind, entry.spots.length]));
  }

  showMarks(kind: MarkKind, on: boolean): void {
    const entry = this.marks.get(kind);
    if (entry) {
      entry.group.visible = on;
      this.invalidate();
    }
  }

  /** 把镜头转到第几处标记的正面 */
  lookAt(kind: MarkKind, index: number): void {
    const spot = this.marks.get(kind)?.spots[index];
    if (!spot) return;
    // 不贴得太近，周围要看得出是船的哪个部位
    const distance = Math.max(spot.size * 7, this.bounds.radius * 0.9);
    const view = new Spherical().setFromVector3(spot.facing.clone().setLength(distance));
    // 朝正上或正下的，斜着看，才分得清船头船尾
    if (Math.sin(view.phi) < 0.5) {
      view.phi = view.phi < Math.PI / 2 ? Math.PI / 6 : (Math.PI * 5) / 6;
      view.theta = MathUtils.degToRad(HOME.azimuth);
    }
    this.moveTo(view, spot.at);
  }

  readonly home = (): void => this.moveTo(this.homeView(), this.bounds.center);

  private homeView(): Spherical {
    const half = MathUtils.degToRad(FOV / 2);
    // 窄画面按宽度留边
    const narrow = Math.min(1, this.camera.aspect);
    return new Spherical(
      (this.bounds.radius / Math.sin(half) / narrow) * 0.68,
      MathUtils.degToRad(90 - HOME.elevation),
      MathUtils.degToRad(HOME.azimuth),
    );
  }

  private place(view: Spherical, target: Vector3): void {
    this.controls.target.copy(target);
    this.camera.position.setFromSpherical(view.clone().makeSafe()).add(target);
    this.controls.update();
    this.invalidate();
  }

  private moveTo(to: Spherical, target: Vector3): void {
    if (this.still) {
      this.place(to, target);
      return;
    }
    const from = new Spherical().setFromVector3(
      this.camera.position.clone().sub(this.controls.target),
    );
    // 走近的一边
    const goal = to.clone();
    goal.theta =
      from.theta +
      MathUtils.euclideanModulo(to.theta - from.theta + Math.PI, 2 * Math.PI) -
      Math.PI;
    this.turn = {
      from,
      to: goal,
      target: [this.controls.target.clone(), target.clone()],
      start: performance.now(),
    };
    this.invalidate();
  }

  private fit(): void {
    const { clientWidth, clientHeight } = this.host;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setSize(clientWidth, clientHeight);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  private readonly invalidate = (): void => {
    this.stale = true;
    if (this.visible) {
      this.frame ||= requestAnimationFrame(this.draw);
    }
  };

  private readonly draw = (now: number): void => {
    this.frame = 0;
    if (!this.visible) return;
    if (this.turn) {
      const { from, to, target, start } = this.turn;
      const t = Math.min(1, (now - start) / TURN_MS);
      const eased = t * t * (3 - 2 * t);
      if (t === 1) this.turn = undefined;
      this.place(
        new Spherical(
          MathUtils.lerp(from.radius, to.radius, eased),
          MathUtils.lerp(from.phi, to.phi, eased),
          MathUtils.lerp(from.theta, to.theta, eased),
        ),
        target[0].clone().lerp(target[1], eased),
      );
    }
    if (this.stale || now - this.lastFrame >= BLINK_FRAME_MS) {
      this.stale = Boolean(this.turn);
      this.lastFrame = now;
      const height = this.renderer.domElement.height;
      this.lights.uniforms.uTime!.value = now / 1000;
      this.lights.uniforms.uPixels!.value = height / 2 / Math.tan(MathUtils.degToRad(FOV / 2));
      this.renderer.render(this.scene, this.camera);
    }
    if (this.stale || this.blinking) {
      this.frame ||= requestAnimationFrame(this.draw);
    }
  };

  private readonly lost = (event: Event): void => {
    event.preventDefault();
    this.onLost();
  };

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.visible = false;
    this.resize.disconnect();
    this.seen.disconnect();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.lost);
    this.scene.environment = null;
    this.environment.dispose();
    this.lights.dispose();
    // 整个上下文一起释放，贴图和网格不用逐个删
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

/** 贴在船体上的标记：朝向取所贴三角形的平均法线 */
function decalSpot(
  decal: ModelData['recipe']['decals'][number],
  { normal }: { normal: BufferAttribute },
): Spot {
  const facing = new Vector3();
  const one = new Vector3();
  for (const index of decal.indices) facing.add(one.fromBufferAttribute(normal, index));
  return {
    at: new Vector3(...decal.position),
    facing: facing.normalize(),
    size: Math.max(...decal.scaling) * 2,
  };
}

/** 徽标面片朝外的一面。有的面片法线朝着船身，看哪边没有被船体挡住 */
function openSide(ship: Mesh, matrix: Matrix4): Vector3 {
  const at = new Vector3().setFromMatrixPosition(matrix);
  const front = new Vector3(0, 0, 1).transformDirection(matrix);
  const back = front.clone().negate();
  const blocked = (side: Vector3) => new Raycaster(at, side).intersectObject(ship).length > 0;
  return blocked(front) && !blocked(back) ? back : front;
}
