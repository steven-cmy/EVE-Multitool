/**
 * 舰船的 3D 预览（three.js / WebGL）。操作和星图一致：左键旋转、右键平移、滚轮往指针处缩放
 * （向下滚是放大）；点船体表面把视点移到那里，双击复位。
 * 画面有变化才重画；有会闪的航行灯、尾焰或全息投影时每秒画约 30 帧，看不见画布时停下。
 */
import {
  ACESFilmicToneMapping,
  BufferAttribute,
  BufferGeometry,
  CompressedTexture,
  type CompressedPixelFormat,
  type CubeTexture,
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
  RGB_BPTC_SIGNED_Format,
  Scene,
  Sphere,
  Spherical,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { KEY_TURN, mapKey } from '@/shared/orbit/keys';
import { attachMapPointer } from '@/shared/orbit/pointer';
import type { BlockFormat, DdsImage } from './dds';
import { engineGroup } from './engines';
import {
  decalMaterial,
  hologramUniforms,
  hullMaterial,
  killmarkMaterial,
  lightMaterial,
  logoMaterial,
  type MarkKind,
  type MarkUniforms,
  placementMatrix,
} from './materials';
import type { HullBanner, ModelData } from './modelApi';
import { skyMesh, skyTexture } from './sky';
import { studio } from './studio';

const GL_FORMAT: Record<BlockFormat, CompressedPixelFormat> = {
  bc1: RGBA_S3TC_DXT1_Format,
  bc3: RGBA_S3TC_DXT5_Format,
  bc4: RED_RGTC1_Format,
  bc5: RED_GREEN_RGTC2_Format,
  bc6h: RGB_BPTC_SIGNED_Format,
  bc7: RGBA_BPTC_Format,
};
const EXTENSION: Record<BlockFormat, string> = {
  bc1: 'WEBGL_compressed_texture_s3tc',
  bc3: 'WEBGL_compressed_texture_s3tc',
  bc4: 'EXT_texture_compression_rgtc',
  bc5: 'EXT_texture_compression_rgtc',
  bc6h: 'EXT_texture_compression_bptc',
  bc7: 'EXT_texture_compression_bptc',
};

/** 默认视角：左前方略偏上，和官方渲染图接近 */
const HOME = { azimuth: 28, elevation: 20 };
const FOV = 30;
/** 闪灯时每帧至少隔多久 */
const BLINK_FRAME_MS = 33;
const TURN_MS = 450;
/** 转过去以后标记亮多久 */
const FLASH_MS = 1600;

/** 星云映在船体上的亮度 */
const SKY_REFLECTION = 9;

/** 一处标记：位置、朝外的方向和大小 */
interface Spot {
  at: Vector3;
  facing: Vector3;
  size: number;
  /** 图案的上方 */
  up?: Vector3;
}

interface Mark extends MarkUniforms {
  group: Group;
  spots: Spot[];
}

/** 镜头的位置，换涂装后接着用 */
export interface SceneView {
  offset: Spherical;
  target: Vector3;
  locked?: Vector3;
}

/** 可以开关的部分 */
export type ScenePart = MarkKind | 'engines' | 'sky';

/** 显卡或浏览器画不了 */
export class UnsupportedError extends Error {}

export class ModelScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 1000);
  private readonly controls: OrbitControls;
  private readonly environments: Record<'studio' | 'sky', WebGLRenderTarget>;
  private readonly sun = new DirectionalLight(0xffffff);
  private readonly detach: () => void;
  private readonly bounds = new Sphere();
  private readonly marks = new Map<MarkKind, Mark>();
  private readonly defaultLogos = {} as Record<HullBanner['kind'], Texture>;
  private readonly logos: Record<HullBanner['kind'], { value: Texture | null }> = {
    corporation: { value: null },
    alliance: { value: null },
  };
  private readonly logoUrls: Partial<Record<HullBanner['kind'], string>> = {};
  private readonly kills = { value: 0 };
  /** 秒；系统设置了减少动态效果时停在 0 */
  private readonly time = { value: 0 };
  private hull!: Mesh;
  private engines?: Group;
  private readonly sky: Mesh;
  /** 点选的位置。锁定时滚轮往这里缩放，平移后解除 */
  private locked?: Vector3;
  private flash?: { mark: Mark; start: number };
  private readonly resize: ResizeObserver;
  private readonly seen: IntersectionObserver;
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly lights = lightMaterial(this.time);
  private blinking = false;
  private gone = false;
  private visible = true;
  private frame = 0;
  private lastFrame = 0;
  private stale = true;
  private turn?: { from: Spherical; to: Spherical; target: [Vector3, Vector3]; start: number };

  constructor(
    private readonly host: HTMLElement,
    data: ModelData,
    private readonly onLost: () => void,
    view?: SceneView,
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
    host.append(renderer.domElement);

    const pmrem = new PMREMGenerator(renderer);
    const room = studio();
    const nebula = skyTexture(data.textures.get(data.recipe.sky)!);
    this.environments = {
      studio: pmrem.fromScene(room.scene, 0.02),
      sky: pmrem.fromCubemap(nebula as unknown as CubeTexture),
    };
    room.dispose();
    pmrem.dispose();
    this.sky = skyMesh(nebula);
    this.scene.add(this.sky);
    this.show('sky', true);
    // 灯跟着镜头，转到哪一面都看得清
    const { sun } = this;
    sun.position.set(-0.6, 1, 0.5);
    this.camera.add(sun, sun.target);
    sun.target.position.set(0, 0, -1);
    this.scene.add(this.camera);

    this.build(data);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.enableDamping = false;
    this.controls.minDistance = this.bounds.radius * 0.35;
    this.controls.maxDistance = this.bounds.radius * 8;
    this.controls.addEventListener('start', () => (this.turn = undefined));
    this.controls.addEventListener('change', () => {
      // 平移离开了点选的位置（滚轮和旋转不会移动视点）
      if (this.locked && !this.turn && this.locked.distanceTo(this.controls.target) > 0.01) {
        this.lock(undefined);
      }
      this.invalidate();
    });
    host.addEventListener('wheel', this.turnWheel, { capture: true, passive: true });
    host.addEventListener('pointerdown', this.pinch, { capture: true });
    host.addEventListener('keydown', this.keyDown);
    this.detach = attachMapPointer(renderer.domElement, {
      click: (x, y) => this.focusAt(x, y),
      doubleClick: () => this.home(),
      menu: () => {},
    });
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
    this.place(view?.offset ?? this.homeView(), view?.target ?? this.bounds.center);
    this.lock(view?.locked);
  }

  view(): SceneView {
    const { target } = this.controls;
    return {
      offset: new Spherical().setFromVector3(this.camera.position.clone().sub(target)),
      target: target.clone(),
      locked: this.locked,
    };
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
      materials.push(hullMaterial(area, recipe.pattern, lookup));
    }
    const ship = new Mesh(hull, materials);
    this.hull = ship;
    this.scene.add(ship);

    const hologram = hologramUniforms(recipe.hologram, lookup, this.time, this.still);
    const base = recipe.areas[0]!;
    for (const decal of recipe.decals) {
      const geometry = share(new BufferAttribute(Uint32Array.from(decal.indices), 1));
      if (decal.kind === 'killmark') {
        this.addMark('killmark', hologram, geometry, decalSpot(decal, attributes), (mark) =>
          killmarkMaterial(decal, lookup, this.kills, mark),
        );
      } else {
        const mesh = new Mesh(geometry, decalMaterial(decal, base, lookup));
        mesh.renderOrder = 1;
        this.scene.add(mesh);
      }
    }
    for (const banner of recipe.banners) {
      const matrix = placementMatrix(banner);
      const { facing, mirrored } = openSide(ship, matrix);
      const spot: Spot = {
        at: new Vector3().setFromMatrixPosition(matrix),
        facing,
        size: Math.max(banner.scaling[0], banner.scaling[1]),
        up: new Vector3(0, 1, 0).transformDirection(matrix),
      };
      this.addMark(
        banner.kind,
        hologram,
        new PlaneGeometry(1, 1).applyMatrix4(matrix),
        spot,
        (mark) => logoMaterial(this.logos[banner.kind], mirrored, mark),
      );
    }
    for (const kind of ['corporation', 'alliance'] as const) {
      this.defaultLogos[kind] = lookup(recipe.logos[kind])!;
      this.logos[kind].value = this.defaultLogos[kind];
    }
    if (recipe.engines) {
      const shapes = lookup(recipe.engines.shapes)!;
      this.engines = engineGroup(recipe.engines, shapes, this.bounds.radius, this.time);
      this.scene.add(this.engines);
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
    hologram: MarkUniforms['hologram'],
    geometry: BufferGeometry,
    spot: Spot,
    material: (mark: Mark) => Material,
  ): void {
    let mark = this.marks.get(kind);
    if (!mark) {
      mark = { group: new Group(), spots: [], boost: { value: 1 }, hologram };
      this.marks.set(kind, mark);
      this.scene.add(mark.group);
    }
    const mesh = new Mesh(geometry, material(mark));
    mesh.renderOrder = 3;
    mark.group.add(mesh);
    mark.spots.push(spot);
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

  show(part: ScenePart, on: boolean): void {
    if (part === 'sky') {
      this.sky.visible = on;
      this.scene.environment = this.environments[on ? 'sky' : 'studio'].texture;
      this.scene.environmentIntensity = on ? SKY_REFLECTION : 1.1;
      this.sun.intensity = on ? 6 : 3.5;
    } else {
      const group = part === 'engines' ? this.engines : this.marks.get(part)?.group;
      if (group) group.visible = on;
    }
    this.invalidate();
  }

  setKills(count: number): void {
    this.kills.value = count;
    this.invalidate();
  }

  /** 换成指定的徽标图；不传时、图片取不到时用客户端的默认徽标 */
  setLogo(kind: HullBanner['kind'], url: string | undefined): void {
    if (this.logoUrls[kind] === url) return;
    this.logoUrls[kind] = url;
    const use = (texture: Texture) => {
      if (this.logoUrls[kind] !== url || this.gone) return;
      this.logos[kind].value = texture;
      this.invalidate();
    };
    use(this.defaultLogos[kind]);
    if (!url) return;
    new TextureLoader().load(
      url,
      (texture) => {
        texture.flipY = false;
        texture.anisotropy = 8;
        use(texture);
      },
      undefined,
      () => console.warn('[model preview] cannot load the logo:', url),
    );
  }

  /** 把镜头转到第几处标记的正面 */
  lookAt(kind: MarkKind, index: number): void {
    const mark = this.marks.get(kind);
    const spot = mark?.spots[index];
    if (!spot) return;
    // 不贴得太近，周围要看得出是船的哪个部位
    const distance = Math.max(spot.size * 4.5, this.bounds.radius * 0.35);
    const view = new Spherical().setFromVector3(spot.facing.clone().setLength(distance));
    // 朝正上或正下的，斜着看，才分得清船头船尾
    if (Math.sin(view.phi) < 0.5) {
      view.phi = view.phi < Math.PI / 2 ? Math.PI / 6 : (Math.PI * 5) / 6;
      // 从图案的下方看过去，徽标才是正的
      view.theta = spot.up ? Math.atan2(-spot.up.x, -spot.up.z) : MathUtils.degToRad(HOME.azimuth);
    }
    this.endFlash();
    if (!this.still) this.flash = { mark, start: performance.now() };
    this.moveTo(view, spot.at);
    this.lock(spot.at);
  }

  home(): void {
    this.lock(undefined);
    this.moveTo(this.homeView(), this.bounds.center);
  }

  /** 点到船体时把视点移到那个点，角度和远近不变 */
  private focusAt(x: number, y: number): void {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const at = new Vector2((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2);
    const ray = new Raycaster();
    ray.setFromCamera(at, this.camera);
    const point = ray.intersectObject(this.hull)[0]?.point;
    if (!point) return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    this.moveTo(new Spherical().setFromVector3(offset), point);
    this.lock(point);
  }

  private lock(point: Vector3 | undefined): void {
    this.locked = point?.clone();
    this.controls.zoomToCursor = !point;
  }

  private endFlash(): void {
    if (this.flash) this.flash.mark.boost.value = 1;
    this.flash = undefined;
  }

  /** 和星图一样，向下滚是放大；触控板的双指缩放带 ctrlKey，方向照旧 */
  private readonly turnWheel = (event: WheelEvent): void => {
    this.turn = undefined;
    this.controls.zoomSpeed = event.ctrlKey ? 1 : -1;
  };

  /** 触屏双指缩放和按住中键拖动用平常的方向 */
  private readonly pinch = (): void => {
    this.controls.zoomSpeed = 1;
  };

  /** 方向键旋转，加减号缩放 */
  private readonly keyDown = (event: KeyboardEvent): void => {
    const key = mapKey(event);
    if (!key) return;
    event.preventDefault();
    this.turn = undefined;
    const { minDistance, maxDistance, target } = this.controls;
    const view = new Spherical().setFromVector3(this.camera.position.clone().sub(target));
    if ('move' in key) {
      view.theta -= key.move[0] * KEY_TURN * 0.006;
      view.phi -= key.move[1] * KEY_TURN * 0.006;
    } else {
      view.radius = MathUtils.clamp(view.radius * key.zoom, minDistance, maxDistance);
    }
    this.place(view, target.clone());
  };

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
      if (!this.still) this.time.value = now / 1000;
      if (this.flash) {
        const t = (now - this.flash.start) / FLASH_MS;
        // 亮两下
        this.flash.mark.boost.value =
          1 + 2 * Math.sin(Math.min(1, Math.max(0, t)) * Math.PI * 2) ** 2;
        if (t >= 1) this.endFlash();
      }
      this.lights.uniforms.uPixels!.value = height / 2 / Math.tan(MathUtils.degToRad(FOV / 2));
      this.renderer.render(this.scene, this.camera);
    }
    const projecting = [...this.marks.values()].some((mark) => mark.group.visible);
    const moving =
      this.blinking || this.flash || (!this.still && (this.engines?.visible || projecting));
    if (this.stale || moving) {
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
    this.gone = true;
    this.detach();
    this.host.removeEventListener('wheel', this.turnWheel, { capture: true });
    this.host.removeEventListener('pointerdown', this.pinch, { capture: true });
    this.host.removeEventListener('keydown', this.keyDown);
    this.resize.disconnect();
    this.seen.disconnect();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.lost);
    this.scene.environment = null;
    for (const target of Object.values(this.environments)) target.dispose();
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
function openSide(ship: Mesh, matrix: Matrix4): { facing: Vector3; mirrored: boolean } {
  const at = new Vector3().setFromMatrixPosition(matrix);
  const front = new Vector3(0, 0, 1).transformDirection(matrix);
  const back = front.clone().negate();
  const blocked = (side: Vector3) => new Raycaster(at, side).intersectObject(ship).length > 0;
  const mirrored = blocked(front) && !blocked(back);
  return { facing: mirrored ? back : front, mirrored };
}
