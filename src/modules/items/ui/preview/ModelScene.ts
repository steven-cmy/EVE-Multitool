/**
 * 舰船的 3D 预览（three.js / WebGL）。操作和星图一致：左键旋转、右键平移、滚轮往指针处缩放
 * （向下滚是放大）；点船体表面把视点移到那里，双击复位。
 * 画面有变化才重画；有会闪的航行灯、尾焰或全息投影时每秒画约 30 帧，看不见画布时停下。
 */
import {
  ACESFilmicToneMapping,
  Box3,
  BufferAttribute,
  BufferGeometry,
  type CubeTexture,
  DirectionalLight,
  Group,
  type Material,
  Matrix4,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  Quaternion,
  Raycaster,
  Scene,
  type ShaderMaterial,
  SkinnedMesh,
  Sphere,
  Spherical,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { type ModelQuality, PRESETS, SlowWatch } from '@/shared/quality/quality';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { KEY_TURN, mapKey } from '@/shared/orbit/keys';
import { attachMapPointer } from '@/shared/orbit/pointer';
import {
  FIREWORKS_AFTER,
  FIREWORKS_DARK,
  STATION_BRIGHT,
  STATION_DARK,
} from '../../../../../scripts/model-preview/shows.mjs';
import { Backdrop } from './backdrop';
import type { DdsImage } from './dds';
import { Dust } from './dust';
import { EffectGroup, type Follow, Lamps, readMesh, routeTexture } from './effects';
import { engineGroup } from './engines';
import { addAreas, readShape, type Shape } from './geometry';
import {
  decalMaterial,
  energyMaterial,
  glowMaterial,
  hologramUniforms,
  holeMaterial,
  hullMaterial,
  killmarkMaterial,
  LIGHT_REACH,
  lightMaterial,
  logoMaterial,
  overlayMaterial,
  type MarkKind,
  type MarkUniforms,
  placementMatrix,
} from './materials';
import {
  type EffectState,
  type HullBanner,
  meshKey,
  type ModelData,
  type ShowData,
  type ModelIntro,
  type ModelStage,
  PARTICLE_ATLAS,
  type Pose,
  type Stance,
} from './modelApi';
import { clings, HullMist } from './mist';
import { Particles } from './particles';
import type { Rig, RigPose } from './rig';
import { skyMesh, skyTexture } from './sky';
import { Cloud } from './cloud';
import { Throttle, type Thrust } from './throttle';
import { angleBetween, type Angles, Glide, Spin } from './spin';
import { isNotch } from '@/shared/orbit/zoom';
import { Stage } from './stage';
import { nebulaRoom, studio } from './studio';
import { Show } from './Show';
import { Bloom, GLOW } from './simple/Bloom';
import { cubeLookup, makeTexture, missingExtension, textureLookup } from './textures';
import { type MountedTurret, Turrets } from './turrets';
import { UnsupportedError } from './unsupported';

/** 默认视角：左前方略偏上，和官方渲染图接近 */
const HOME = { azimuth: 28, elevation: 20 };
const FOV = 30;
/** 闪灯时每帧至少隔多久 */
const BLINK_FRAME_MS = 33;
const TURN_MS = 450;
/** 转过去以后标记亮多久 */
const FLASH_MS = 1600;

/** 刚打开时：镜头从多远推近、推多久（毫秒）、画面多久从全黑淡入（秒）。对照游戏录屏 */
const INTRO_FAR = 1.1;
const INTRO_PUSH_MS = 3000;
const INTRO_FADE = 0.4;

/**
 * 信息窗口里照亮船的灯：正上方一个白色的太阳，和围着船的四盏灯。位置和范围按船体半径算，
 * 数字来自客户端的灯光文件和引擎的公开源码。
 */
const RIG = {
  places: [
    [1.118, 0.6, 0],
    [-1.118, 0.6, 0],
    [0, 0.6, 1.118],
    [0, 0.6, -1.118],
  ] as [number, number, number][],
  tilt: new Quaternion(0.218, 0, 0, 0.976),
  reach: 1.945,
  // 文件里的 1.3 乘 0.357
  level: 0.464,
};
const OVERHEAD = new Vector3(0, 1, 0);

/** 开着天空盒或在展示场景里时，主光源在镜头坐标里的方向：左上方 */
const SUN_FROM = new Vector3(-0.6, 1, 1.5);

/** 星云映在船体上的亮度 */
const SKY_REFLECTION = 9;

/** 一处标记：位置、朝外的方向和大小 */
interface Spot {
  at: Vector3;
  facing: Vector3;
  size: number;
  /** 图案的上方 */
  up?: Vector3;
  /** 跟着哪根骨骼动 */
  bone?: number;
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
  /** 动画放到哪了 */
  pose?: RigPose;
}

/** 飞行状态：停靠、跃迁，或者航速占最大航速的比例，0 是停着 */
export type Flight = 'docked' | 'warp' | number;
/** 停靠时引擎熄火；太空里停着时留一点火焰 */
const thrustOf = (flight: Flight): Thrust =>
  flight === 'docked'
    ? { speed: 0, idle: 0 }
    : { speed: flight === 'warp' ? 1.25 : flight, idle: 0.4 };

/** 船体动画的哪一段，特效文件里叫什么 */
const RANGES = {
  normal: 'NormalLoop',
  toWarp: 'Normal2Warp',
  warp: 'WarpLoop',
  toNormal: 'Warp2Normal',
} as const;
/** 特效算一次平均超过这么多毫秒，就隔一次画面再算 */
const SLOW_MS = 10;
/** 光斑两边都超过船体半径的这么多倍时画在船体后面，不然整艘船像蒙了一层雾 */
const WIDE = 4;

/** 可以开关的部分 */
export type ScenePart = MarkKind | 'sky';

export interface SceneSettings {
  /** 换过的天空盒；不传用默认的 */
  sky?: DdsImage;
  /** 船固定在画面中间，只能旋转和缩放；不放开场的灯光 */
  fixed?: boolean;
  /** 战术驱逐舰的模式 */
  stance?: Stance;
  /** 不传的是“高” */
  quality?: ModelQuality;
  /** 一直画得慢；只在传了的时候量，只叫一次 */
  onSlow?: () => void;
}

export { UnsupportedError };

export class ModelScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 1000);
  private readonly controls: OrbitControls;
  private readonly environments: Partial<Record<'studio' | 'sky' | 'stage', WebGLRenderTarget>> =
    {};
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
  /** 只照亮船体的光雾 */
  private mist?: HullMist;
  private readonly kills = { value: 0 };
  /** 秒；系统设置了减少动态效果时停在 0 */
  private readonly time = { value: 0 };
  private hull!: Mesh;
  private stage?: Stage;
  private turrets?: Turrets;
  private engines?: Group;
  /** 进入跃迁的程度，尾焰按它变色 */
  private readonly warped = { value: 0 };
  private readonly throttle = new Throttle();
  private readonly gain = { value: 0 };
  private readonly speed = { value: 0 };
  /** 附带的灯光和特效，每次画面换一份清单 */
  private effects!: EffectGroup;
  /** 现在画的清单 */
  private shown?: EffectState;
  /** 特效上一次走到第几秒 */
  private lived?: number;
  /** 刚换过状态。减少动态效果时靠它知道要重算一次稳定的样子 */
  private jumped = true;
  /** 特效算一次平均要几毫秒；太慢时这一次画面歇着 */
  private cost = 0;
  private resting = false;
  private particles?: Particles;
  private dust!: Dust;
  /** 正在放的烟花 */
  private fireworks?: { show: Show; from: number; dark: boolean; done: () => void };
  private cloud?: Cloud;
  private bloom?: Bloom;
  /** 画得慢不慢；不用量的时候没有 */
  private slow?: SlowWatch;
  /** 上一次画完接着就要画下一次：两次之间隔多久才看得出快慢 */
  private flowing = false;
  private flight: Flight = 0;
  /** 星门启动了没有 */
  private gate = true;
  /** 是不是信息窗口的灯光：没开天空盒，也不是展示场景 */
  private windowed = false;
  private rig?: Rig;
  /** 上一次画的是哪一段 */
  private posed?: Rig['stage'];
  /** 跟着骨骼动的面片和航行灯 */
  private readonly riders: { mesh: Mesh; bone?: number }[] = [];
  private navigation?: { points: Points; lights: ModelData['recipe']['lights'] };
  private lamps!: Lamps;
  private sky!: Mesh;
  private readonly backdrop?: Backdrop;
  /** 点选的位置。锁定时双指往这里缩放，平移后解除 */
  private locked?: Vector3;
  private readonly spin = new Spin();
  private readonly glide = new Glide();
  /** 现在的滚动事件，分几帧交给缩放 */
  private wheel?: { event: WheelEvent; sending: boolean };
  /** 上一次的水平角度；自动转过去的不算圈数 */
  private azimuth = 0;
  private guided = false;
  /** 手动或者惯性带着水平转过了多少弧度 */
  onSpin?: (radians: number) => void;
  private flash?: { mark: Mark; start: number };
  /** 刚打开时的灯光；第一次画的时候才开始计时 */
  private intro?: { data: ModelIntro; start?: number };
  /** 信息窗口的四盏灯；没有这种灯光的是空的 */
  private rigLights: PointLight[] = [];
  /** 主光源、四盏灯和环境光平时的亮度 */
  private level = { sun: 0, lamps: 0, room: 0 };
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
  private turn?: {
    from: Spherical;
    to: Spherical;
    target: [Vector3, Vector3];
    start: number;
    ms?: number;
  };

  constructor(
    private readonly host: HTMLElement,
    private readonly data: ModelData,
    private readonly onLost: () => void,
    view?: SceneView,
    private readonly settings: SceneSettings = {},
  ) {
    try {
      this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    } catch (error) {
      throw new UnsupportedError(error instanceof Error ? error.message : String(error));
    }
    const { renderer } = this;
    const missing = missingExtension(renderer, data.textures.values());
    if (missing) {
      this.renderer.dispose();
      throw new UnsupportedError(`missing ${missing}`);
    }
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.domElement.addEventListener('webglcontextlost', this.lost);
    host.append(renderer.domElement);

    this.addStudio();
    if (data.recipe.backdrop) {
      this.backdrop = new Backdrop(data.recipe.backdrop, (path) => {
        const image = data.textures.get(path);
        return image && makeTexture(image);
      });
      this.scene.add(this.backdrop.mesh);
    }
    this.setSky(settings.sky ?? data.textures.get(data.recipe.sky)!);
    this.build(data);
    this.show('sky', false);
    if (view?.pose) this.rig?.restore(view.pose);
    if (settings.stance) this.rig?.take(settings.stance, 0, true);
    this.addSun();

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enablePan = !settings.fixed;
    this.controls.screenSpacePanning = true;
    this.controls.enableDamping = false;
    this.controls.minDistance = this.bounds.radius * 0.35;
    this.controls.maxDistance = Math.max(this.bounds.radius * 8, (this.cloud?.length ?? 0) * 1.5);
    this.controls.addEventListener('start', () => (this.turn = undefined));
    this.controls.addEventListener('change', () => {
      // 平移离开了点选的位置（滚轮和旋转不会移动视点）
      if (this.locked && !this.turn && this.locked.distanceTo(this.controls.target) > 0.01) {
        this.lock(undefined);
      }
      const at = this.angles();
      this.spin.drag(at, performance.now());
      const turned = angleBetween(this.azimuth, at[0]);
      this.azimuth = at[0];
      if (turned && !this.turn && !this.guided) this.onSpin?.(turned);
      this.invalidate();
    });
    this.controls.addEventListener('end', () => {
      if (this.still) this.spin.stop();
      else this.spin.release(performance.now());
      this.invalidate();
    });
    host.addEventListener('wheel', this.turnWheel, { capture: true, passive: false });
    host.addEventListener('pointerdown', this.pinch, { capture: true });
    host.addEventListener('keydown', this.keyDown);
    this.detach = attachMapPointer(renderer.domElement, {
      click: (x, y) => {
        if (!settings.fixed) this.focusAt(x, y);
      },
      doubleClick: () => this.home(),
      menu: () => {},
    });
    this.lights.uniforms.uReach!.value = this.bounds.radius * LIGHT_REACH;
    this.camera.near = this.bounds.radius / 100;
    this.camera.far = Math.max(this.controls.maxDistance * 1.5, data.recipe.stage?.size ?? 0);

    this.setQuality(settings.quality ?? PRESETS.high);
    if (settings.onSlow) this.slow = new SlowWatch();
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.seen = new IntersectionObserver((entries) => {
      // 一次可能送来几条，最后一条才是现在的
      this.visible = entries[entries.length - 1]?.isIntersecting ?? true;
      this.invalidate();
    });
    this.seen.observe(host);
    this.fit();
    this.guide(view?.offset ?? this.homeView(), view?.target ?? this.bounds.center);
    this.lock(view?.locked);
    // 换涂装时不重放
    if (!view && !settings.fixed && !this.still && data.recipe.intro)
      this.startIntro(data.recipe.intro);
  }

  /** 贴图的大小在下载时就定了，不在这里换 */
  setQuality({ detail, lights, particles, extras }: ModelQuality): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, detail === 'high' ? 2 : 1));
    this.lamps.on = lights;
    this.effects.glints.visible = lights;
    if (this.navigation) this.navigation.points.visible = lights;
    this.effects.streams.visible = particles;
    this.dust.group.visible = particles;
    if (this.particles) this.particles.mesh.visible = particles;
    if (this.cloud) this.cloud.behind.visible = this.cloud.over.visible = extras;
    if (extras) this.bloom ??= new Bloom();
    else {
      this.bloom?.dispose();
      this.bloom = undefined;
    }
    this.slow?.restart();
    this.invalidate();
  }

  private light(share: number): void {
    this.sun.intensity = this.level.sun * share;
    for (const lamp of this.rigLights) lamp.intensity = this.level.lamps * share;
    this.scene.environmentIntensity = this.level.room * share;
  }

  /** 从全黑开始，一圈灯绕着船边转边亮，镜头慢慢推近 */
  private startIntro(data: ModelIntro): void {
    this.intro = { data };
    this.renderer.domElement.style.opacity = '0';
    const home = this.homeView();
    const far = home.clone();
    far.radius *= INTRO_FAR;
    this.guide(far, this.bounds.center);
    this.moveTo(home, this.bounds.center);
    if (this.turn) this.turn.ms = INTRO_PUSH_MS;
  }

  private playIntro(now: number): void {
    const { intro } = this;
    if (!intro) return;
    if (intro.start === undefined) {
      intro.start = now;
      if (this.turn) this.turn.start = now;
    }
    const { rate, light, turn } = intro.data;
    const seconds = (now - intro.start) / 1000;
    const at = seconds * rate;
    if (at >= light.length - 1) {
      this.endIntro();
      return;
    }
    const sample = (list: number[]) =>
      MathUtils.lerp(list[Math.floor(at)]!, list[Math.floor(at) + 1]!, at % 1);
    this.renderer.domElement.style.opacity = String(Math.min(1, seconds / INTRO_FADE));
    this.light(sample(light));
    this.turnRig(sample(turn));
  }

  private endIntro(): void {
    this.intro = undefined;
    this.turnRig(0);
    this.light(1);
    this.renderer.domElement.style.opacity = '';
  }

  /** 不开天空盒时的环境和灯光 */
  private addStudio(): void {
    const { reflection } = this.data.recipe;
    const image = reflection && this.data.textures.get(reflection.map);
    const map = image && skyTexture(image);
    const room = map ? nebulaRoom(map, reflection!.strength) : studio();
    const pmrem = new PMREMGenerator(this.renderer);
    this.environments.studio = pmrem.fromScene(room.scene, map ? 0 : 0.02);
    room.dispose();
    map?.dispose();
    pmrem.dispose();
    if (!map) return;
    this.rigLights = RIG.places.map(
      () => new PointLight(0xffffff, 0, RIG.reach * reflection!.radius, 2),
    );
    this.scene.add(...this.rigLights);
    this.turnRig(0);
  }

  /** 四盏灯绕着船摆好，离停下来的位置还差 `turn` 弧度 */
  private turnRig(turn: number): void {
    const { reflection, intro } = this.data.recipe;
    this.rigLights.forEach((lamp, i) =>
      lamp.position
        .set(...RIG.places[i]!)
        .applyAxisAngle(OVERHEAD, (intro?.last ?? 0) + turn)
        .applyQuaternion(RIG.tilt)
        .multiplyScalar(reflection!.radius),
    );
  }

  view(): SceneView {
    const { target } = this.controls;
    return {
      offset: new Spherical().setFromVector3(this.camera.position.clone().sub(target)),
      target: target.clone(),
      locked: this.locked,
      pose: this.rig?.pose,
    };
  }

  private build(data: ModelData): void {
    const { recipe } = data;
    const lookup = textureLookup(data.textures);
    const cube = cubeLookup(data.textures);
    const shape = readShape(data.geometry, recipe);
    const { attributes, solid } = shape;
    const hull = shape.whole;
    this.lamps = new Lamps(data.live.read().lights.length, recipe.effects.profiles, recipe.engines);
    const lamps = this.lamps.uniforms;
    if (shape.rig) {
      this.rig = shape.rig;
      this.scene.add(this.rig.root);
    }
    const materials: Material[] = [];
    for (const area of recipe.areas) {
      addAreas(hull, recipe.geometry, area, materials.length);
      // 烧痕要模型里带着每个顶点烧到多少
      const drawn = recipe.geometry.burnt ? area : { ...area, burn: undefined };
      materials.push(hullMaterial(drawn, recipe.pattern, lookup, lamps));
    }
    for (const area of recipe.energy) {
      addAreas(hull, recipe.geometry, area, materials.length);
      materials.push(energyMaterial(area, lookup, this.time));
    }
    this.hull = solid(hull, materials);
    this.scene.add(this.hull);
    for (const overlay of recipe.overlays) {
      if (!lookup(overlay.textures.volume)) continue;
      const layer = solid(hull, overlayMaterial(overlay, lookup));
      layer.renderOrder = 1;
      this.scene.add(layer);
    }
    if (recipe.stage) {
      // 炮台展开以后和没变形时差得远
      this.poseBounds();
      this.addStage(recipe.stage, lookup, solid);
    } else {
      hull.computeBoundingBox();
      hull.boundingBox!.getBoundingSphere(this.bounds);
    }
    // 没变形的船体，只用来看徽标朝哪边
    const ship = new Mesh(hull, materials);

    const hologram = hologramUniforms(recipe.hologram, lookup, this.time, this.still);
    for (const decal of recipe.decals) {
      if (decal.kind === 'hole' && !lookup(decal.textures.hole)) continue;
      const geometry = shape.part(new BufferAttribute(Uint32Array.from(decal.indices), 1));
      if (decal.kind === 'killmark') {
        this.addMark('killmark', hologram, decalSpot(decal, attributes), (mark) =>
          solid(geometry, killmarkMaterial(decal, lookup, this.kills, mark)),
        );
      } else {
        const base =
          recipe.areas.find(
            ({ index, count }) => decal.area >= index && decal.area < index + count,
          ) ?? recipe.areas[0]!;
        const mesh = solid(
          geometry,
          decal.kind === 'glow'
            ? glowMaterial(decal, lookup)
            : decal.kind === 'hole'
              ? holeMaterial(decal, base, lookup, cube, lamps)
              : decalMaterial(decal, base, lookup, lamps),
        );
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
        bone: banner.bone,
      };
      this.addMark(banner.kind, hologram, spot, (mark) => {
        const mesh = new Mesh(
          new PlaneGeometry(1, 1).applyMatrix4(matrix),
          logoMaterial(this.logos[banner.kind], mirrored, mark),
        );
        this.riders.push({ mesh, bone: banner.bone });
        return mesh;
      });
    }
    for (const kind of ['corporation', 'alliance'] as const) {
      const logo = lookup(recipe.logos[kind]);
      if (!logo) continue;
      this.defaultLogos[kind] = logo;
      this.logos[kind].value = logo;
    }
    if (recipe.engines) {
      const { shapes, gradients, noise } = recipe.engines;
      const textures = {
        shapes: lookup(shapes)!,
        gradients: [lookup(gradients[0])!, lookup(gradients[1])!] as [Texture, Texture],
        noise: lookup(noise)!,
      };
      this.engines = engineGroup(recipe.engines, textures, this.bounds.radius, {
        time: this.time,
        warped: this.warped,
        gain: this.gain,
        speed: this.speed,
      });
      this.scene.add(this.engines);
      shines(this.engines);
    }
    this.addLights(recipe.lights);
    const traffic = {
      routes: new Map(
        [...data.traffic.routes].map(([path, routes]) => [path, routeTexture(routes)]),
      ),
      spots: data.traffic.spots,
    };
    this.effects = new EffectGroup(
      data.live.read(),
      data.shapes,
      traffic,
      lookup,
      this.time,
      lamps,
      WIDE * (recipe.effects.size || Infinity),
    );
    this.scene.add(this.effects.group);
    const atlas = lookup(PARTICLE_ATLAS);
    if (atlas) {
      this.particles = new Particles(atlas);
      this.scene.add(this.particles.mesh);
    }
    const hazes = data.live.read().meshes.filter(clings);
    if (hazes.length > 0) {
      this.mist = new HullMist(hazes, solid, this.hull.geometry);
      this.scene.add(this.mist.mesh);
      this.mist.mesh.layers.set(MIST);
      shines(this.mist.mesh);
    }
    this.dust = new Dust(
      data.live.read().dust,
      (item) => readMesh(data.shapes.get(meshKey(item))!, item.area, item.count),
      lookup,
      this.particles?.field,
    );
    this.scene.add(this.dust.group);
    shines(this.effects.group, this.dust.group);
    if (this.particles) shines(this.particles.mesh);
    const [vapor] = data.live.read().clouds;
    if (vapor && data.cloud) {
      this.cloud = new Cloud(
        vapor,
        data.cloud,
        lookup(vapor.ramp)!,
        this.bounds.center,
        (material) => solid(hull, material),
      );
      this.scene.add(this.cloud.behind, this.cloud.over);
    }
    // 挡住后面的光；透明的分区不挡
    const [solidArea, clear] = [
      new MeshBasicMaterial({ colorWrite: false }),
      new MeshBasicMaterial({ visible: false }),
    ];
    const blocker = solid(
      hull,
      materials.map(({ transparent }) => (transparent ? clear : solidArea)),
    );
    blocker.layers.set(GLOW);
    blocker.renderOrder = -1;
    this.scene.add(blocker);
  }

  /** 按现在的姿势算范围 */
  private poseBounds(): void {
    const box = new Box3();
    const at = new Vector3();
    const { count } = this.hull.geometry.attributes.position!;
    for (let i = 0; i < count; i++) box.expandByPoint(this.hull.getVertexPosition(i, at));
    box.getBoundingSphere(this.bounds);
  }

  /** 单独看一件装备时的场景 */
  private addStage(
    recipe: ModelStage,
    lookup: (path: string) => Texture | undefined,
    solid: Shape['solid'],
  ): void {
    const { textures } = this.data;
    const reflection = skyTexture(textures.get(recipe.reflection)!);
    this.stage = new Stage(recipe, skyTexture(textures.get(recipe.sky)!), lookup);
    this.stage.reflect(solid, this.hull);
    this.scene.add(this.stage.group);
    const pmrem = new PMREMGenerator(this.renderer);
    this.environments.stage = pmrem.fromCubemap(reflection as unknown as CubeTexture);
    pmrem.dispose();
    reflection.dispose();
  }

  /** 换船身上的炮台 */
  mount(turrets: MountedTurret[]): void {
    if (this.turrets) {
      this.scene.remove(this.turrets.group);
      this.turrets.dispose();
    }
    this.turrets = new Turrets(turrets, this.data.recipe.mounts, this.lamps.uniforms);
    this.scene.add(this.turrets.group);
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  /** 特效往前走到现在：状态机、曲线和烟都按这一刻的航速、镜头算 */
  private live(follow?: Follow): void {
    const now = this.time.value;
    this.resting = this.cost > SLOW_MS && !this.resting && !this.still;
    if (!this.resting || !this.shown) {
      const start = performance.now();
      this.shown = this.advance(now);
      this.cost += (performance.now() - start - this.cost) * 0.1;
      this.effects.use(this.shown);
      this.lamps.use(this.shown.lights);
      this.mist?.use(this.shown.meshes.filter(clings));
    }
    this.effects.update(now, follow);
    this.lamps.update(now, follow);
    this.dust.use(this.shown.dust);
    this.dust.update(now, this.camera, follow);
    this.particles?.update(this.shown.emitters, now, now, this.camera, follow);
    this.celebrate(now);
  }

  /** 减少动态效果时放不了烟花 */
  get plays(): boolean {
    return !this.still;
  }

  /** 放一轮烟花：空间站的灯先暗下去，两秒后开始；放完自己收掉 */
  launch(data: ShowData, textures: Map<string, DdsImage>): Promise<void> {
    const show = new Show(data, textures, this.time);
    show.group.visible = false;
    this.scene.add(show.group);
    shines(show.group);
    this.data.live.vary(STATION_DARK);
    this.invalidate();
    return new Promise((done) => {
      this.fireworks = { show, from: this.time.value, dark: true, done };
    });
  }

  private celebrate(now: number): void {
    const { fireworks } = this;
    if (!fireworks) return;
    const { show, from } = fireworks;
    if (fireworks.dark && now > from + FIREWORKS_DARK) {
      fireworks.dark = false;
      this.data.live.vary(STATION_BRIGHT);
    }
    if (now < from + FIREWORKS_AFTER) return;
    show.group.visible = true;
    show.update(this.camera);
    if (!show.over || fireworks.dark) return;
    this.fireworks = undefined;
    this.scene.remove(show.group);
    show.dispose();
    fireworks.done();
  }

  private advance(now: number): EffectState {
    const { live } = this.data;
    live.stage(RANGES[this.rig?.stage ?? 'normal'], !this.gate);
    live.fly({
      // 停靠、跃迁的变量当场就换，航速跟着火焰慢慢变
      docked: this.flight === 'docked',
      warping: this.flight === 'warp',
      speed: this.engines ? this.throttle.speed : typeof this.flight === 'number' ? this.flight : 0,
    });
    const { elements } = this.camera.matrixWorld;
    live.look(
      [elements[8]!, elements[9]!, elements[10]!],
      this.camera.position.distanceTo(this.bounds.center),
    );
    if (!this.still) live.step(now - (this.lived ?? now));
    else if (this.jumped) live.rest();
    this.lived = now;
    this.jumped = false;
    return live.read();
  }

  /** 主光源；船体会挡住自己 */
  private addSun(): void {
    const { sun, renderer, bounds } = this;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.hull.castShadow = this.hull.receiveShadow = true;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = bounds.radius * 0.002;
    const view = sun.shadow.camera;
    // 展开以后比平时大
    const reach = bounds.radius * (this.rig?.warps || this.rig?.poses[1] ? 1.25 : 1);
    view.left = view.bottom = -reach;
    view.right = view.top = reach;
    view.near = bounds.radius * 0.5;
    view.far = bounds.radius * 3.5;
    this.scene.add(sun, sun.target);
    sun.target.position.copy(bounds.center);
  }

  /** 主光源的位置：信息窗口里在正上方，别处跟着镜头，转到哪一面都看得清 */
  private sunAt(): Vector3 {
    const from = this.windowed
      ? OVERHEAD.clone()
      : SUN_FROM.clone().applyQuaternion(this.camera.quaternion);
    return from.setLength(this.bounds.radius * 2).add(this.bounds.center);
  }

  /** 灯或镜头转了才重画阴影 */
  private aimSun(): void {
    const { sun } = this;
    const at = this.sunAt();
    if (at.distanceToSquared(sun.position) < 1e-6) return;
    sun.position.copy(at);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** 火焰和尾迹跟着航速变；熄火后不画 */
  private thrust(now: number): void {
    if (!this.engines) return;
    if (this.throttle.update(now, thrustOf(this.flight), this.still)) this.stale = true;
    const gain = this.data.recipe.engines?.alwaysOn ? 1 : this.throttle.gain;
    this.gain.value = gain;
    this.speed.value = this.throttle.speed;
    this.lamps.thrust(gain, this.warped.value);
    this.engines.visible = gain > 0.01;
  }

  /** 会不会飞：有引擎或跃迁动画。空间站、星门这类没有 */
  get flies(): boolean {
    return this.engines !== undefined || this.warps;
  }

  /** 能不能进出跃迁 */
  get warps(): boolean {
    return this.rig?.warps ?? false;
  }

  /** 有没有停靠时会变的 */
  /** 有体积云，但这次没有下载 */
  get lacksCloud(): boolean {
    return !this.cloud && this.data.live.read().clouds.length > 0;
  }

  get docks(): boolean {
    return (
      this.data.live.docks || (this.engines !== undefined && !this.data.recipe.engines?.alwaysOn)
    );
  }

  /** 有没有跟着击杀数变的特效 */
  get countsKills(): boolean {
    return this.data.live.kills;
  }

  /** 换飞行状态。跃迁要展开，离开跃迁要收回；正在展开或收回时，放完这一段再换 */
  fly(flight: Flight): void {
    this.flight = flight;
    this.rig?.warp(flight === 'warp', this.time.value, this.still);
    this.jumped = true;
    this.invalidate();
  }

  /** 是不是能启动的星门 */
  get hasGate(): boolean {
    return this.data.recipe.effects.gate;
  }

  /** 启动或关掉星门 */
  openGate(on: boolean): void {
    this.gate = on;
    this.jumped = true;
    this.invalidate();
  }

  /** 能选的姿势和现在的姿势 */
  get poses(): Pose[] {
    return this.rig?.poses ?? [];
  }

  get posture(): Pose {
    return this.rig?.chosen ?? 'normal';
  }

  /** 有没有机库门 */
  get hasDoors(): boolean {
    return this.rig?.hasDoors ?? false;
  }

  /** 能不能装填 */
  get reloads(): boolean {
    return !this.still && (this.rig?.reloads ?? false);
  }

  /** 换姿势，会放过渡 */
  take(pose: Pose): void {
    this.rig?.take(pose, this.time.value, this.still);
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  /** 开关机库门 */
  open(on: boolean): void {
    this.rig?.open(on, this.time.value, this.still);
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  /** 装填一次 */
  reload(): void {
    this.rig?.reload();
    this.invalidate();
  }

  /** 船体走到这一刻的姿势，灯光、徽标都跟着；返回是不是正在展开或收回 */
  private pose(): boolean {
    const { rig } = this;
    if (!rig) {
      this.turrets?.update(this.time.value);
      this.live();
      return false;
    }
    const moving = rig.update(this.time.value);
    this.turrets?.update(this.time.value, rig);
    this.warped.value = rig.warped(this.time.value);
    const changed = rig.stage !== this.posed;
    this.posed = rig.stage;
    if (changed) this.jumped = true;
    if (moving || changed) this.renderer.shadowMap.needsUpdate = true;
    const follow = rig.bends ? (bone: number | undefined) => rig.matrix(bone) : undefined;
    this.live(follow);
    for (const { mesh, bone } of this.riders) {
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(rig.matrix(bone));
    }
    if (this.navigation) {
      const { points, lights } = this.navigation;
      const places = points.geometry.getAttribute('position');
      const place = new Vector3();
      lights.forEach((light, i) => {
        place.set(...light.position).applyMatrix4(rig.matrix(light.bone));
        places.setXYZ(i, place.x, place.y, place.z);
      });
      places.needsUpdate = true;
    }
    return moving;
  }

  private addMark(
    kind: MarkKind,
    hologram: MarkUniforms['hologram'],
    spot: Spot,
    make: (mark: Mark) => Mesh,
  ): void {
    let mark = this.marks.get(kind);
    if (!mark) {
      mark = { group: new Group(), spots: [], boost: { value: 1 }, hologram };
      this.marks.set(kind, mark);
      this.scene.add(mark.group);
    }
    const mesh = make(mark);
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
    this.navigation = { points, lights };
    this.scene.add(points);
  }

  /** 每种标记有几处 */
  counts(): Partial<Record<MarkKind, number>> {
    return Object.fromEntries([...this.marks].map(([kind, entry]) => [kind, entry.spots.length]));
  }

  show(part: ScenePart, on: boolean): void {
    if (part === 'sky') {
      this.sky.visible = on;
      if (this.backdrop) this.backdrop.mesh.visible = !on;
      if (this.stage) this.stage.group.visible = !on;
      const around = on ? 'sky' : this.stage ? 'stage' : 'studio';
      this.scene.environment = this.environments[around]!.texture;
      const reach = this.data.recipe.reflection?.radius ?? 0;
      this.windowed = around === 'studio' && this.rigLights.length > 0;
      this.lamps.uniforms.uStudio.value = this.windowed ? 1 : 0;
      this.level =
        around !== 'studio'
          ? { sun: 6, lamps: 0, room: SKY_REFLECTION }
          : this.windowed
            ? { sun: Math.PI, lamps: RIG.level * reach * reach, room: 1 }
            : { sun: 2.8, lamps: 0, room: 0.85 };
      this.light(1);
    } else {
      const group = this.marks.get(part)?.group;
      if (group) group.visible = on;
    }
    this.invalidate();
  }

  /** 换一个天空盒，船体上的反光跟着换 */
  setSky(image: DdsImage): void {
    const texture = skyTexture(image);
    const pmrem = new PMREMGenerator(this.renderer);
    const next = pmrem.fromCubemap(texture as unknown as CubeTexture);
    pmrem.dispose();
    const { sky: old } = this;
    this.sky = skyMesh(texture);
    this.scene.add(this.sky);
    this.environments.sky?.dispose();
    this.environments.sky = next;
    if (old) {
      this.scene.remove(old);
      const material = old.material as ShaderMaterial;
      (material.uniforms.tSky!.value as Texture).dispose();
      material.dispose();
      old.geometry.dispose();
      this.show('sky', old.visible);
    }
  }

  setKills(count: number): void {
    this.kills.value = count;
    this.data.live.kill(count, this.still);
    this.jumped = true;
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
    const moved = this.rig?.matrix(spot.bone) ?? new Matrix4();
    const at = spot.at.clone().applyMatrix4(moved);
    const facing = spot.facing.clone().transformDirection(moved);
    const up = spot.up?.clone().transformDirection(moved);
    const distance = Math.max(spot.size * 4.5, this.bounds.radius * 0.35);
    const view = new Spherical().setFromVector3(facing.setLength(distance));
    // 朝正上或正下的，斜着看，才分得清船头船尾
    if (Math.sin(view.phi) < 0.5) {
      view.phi = view.phi < Math.PI / 2 ? Math.PI / 6 : (Math.PI * 5) / 6;
      // 从图案的下方看过去，徽标才是正的
      view.theta = up ? Math.atan2(-up.x, -up.z) : MathUtils.degToRad(HOME.azimuth);
    }
    this.endFlash();
    if (!this.still) this.flash = { mark, start: performance.now() };
    this.moveTo(view, at);
    this.lock(at);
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
    // 船体会变形，范围要按现在的样子重算
    if (this.hull instanceof SkinnedMesh) {
      this.hull.computeBoundingBox();
      this.hull.computeBoundingSphere();
    }
    const point = ray.intersectObject(this.hull)[0]?.point;
    if (!point) return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    this.moveTo(new Spherical().setFromVector3(offset), point);
    this.lock(point);
  }

  private lock(point: Vector3 | undefined): void {
    this.locked = point?.clone();
  }

  private endFlash(): void {
    if (this.flash) this.flash.mark.boost.value = 1;
    this.flash = undefined;
  }

  /** 和星图一样，向下滚是放大；触控板的双指缩放带 ctrlKey，方向照旧 */
  private readonly turnWheel = (event: WheelEvent): void => {
    this.turn = undefined;
    if (this.wheel?.sending) return;
    this.controls.zoomSpeed = event.ctrlKey ? 1 : -1;
    this.controls.zoomToCursor = false;
    // 触控板本来就是连续的
    if (this.still || event.ctrlKey || !isNotch(event)) return;
    event.preventDefault();
    event.stopPropagation();
    this.wheel = { event, sending: false };
    this.glide.push(event.deltaY, performance.now());
    this.invalidate();
  };

  private angles(): Angles {
    return [this.controls.getAzimuthalAngle(), this.controls.getPolarAngle()];
  }

  /** 松手后接着转，滚轮一格分几帧走完 */
  private coast(now: number): void {
    if (this.spin.moving) {
      const [theta, phi] = this.spin.step(now);
      const view = new Spherical().setFromVector3(
        this.camera.position.clone().sub(this.controls.target),
      );
      view.theta += theta;
      view.phi += phi;
      this.place(view, this.controls.target.clone());
    }
    if (this.glide.moving && this.wheel) {
      const { clientX, clientY, deltaMode } = this.wheel.event;
      this.wheel.sending = true;
      this.renderer.domElement.dispatchEvent(
        new WheelEvent('wheel', {
          clientX,
          clientY,
          deltaMode,
          deltaY: this.glide.step(now),
          cancelable: true,
        }),
      );
      this.wheel.sending = false;
    }
  }

  /** 按下时停住惯性。触屏双指缩放和按住中键拖动用平常的方向；只有双指缩放跟着手指 */
  private readonly pinch = (event: PointerEvent): void => {
    this.controls.zoomToCursor =
      event.pointerType === 'touch' && !this.locked && !this.settings.fixed;
    this.glide.stop();
    this.spin.hold(this.angles(), performance.now());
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
    const view = new Spherical(
      1,
      MathUtils.degToRad(90 - HOME.elevation),
      MathUtils.degToRad(HOME.azimuth),
    );
    // 从这个方向看，整艘船都放得进画面的最近距离，四周留一点边
    const ahead = new Vector3().setFromSpherical(view);
    const right = new Vector3(0, 1, 0).cross(ahead).normalize();
    const up = ahead.clone().cross(right);
    const tall = Math.tan(MathUtils.degToRad(FOV / 2)) * 0.8;
    const wide = tall * this.camera.aspect;
    const at = new Vector3();
    const { position } = this.hull.geometry.attributes;
    const step = Math.ceil(position!.count / 20000);
    for (let i = 0; i < position!.count; i += step) {
      if (this.stage) this.hull.getVertexPosition(i, at);
      else at.fromBufferAttribute(position as BufferAttribute, i);
      at.sub(this.bounds.center);
      const need = Math.max(Math.abs(at.dot(up)) / tall, Math.abs(at.dot(right)) / wide);
      view.radius = Math.max(view.radius, need + at.dot(ahead));
    }
    return view;
  }

  private place(view: Spherical, target: Vector3): void {
    this.controls.target.copy(target);
    this.camera.position.setFromSpherical(view.clone().makeSafe()).add(target);
    this.controls.update();
    this.invalidate();
  }

  /** 直接摆过去，不算转船 */
  private guide(view: Spherical, target: Vector3): void {
    this.guided = true;
    this.place(view, target);
    this.guided = false;
  }

  private moveTo(to: Spherical, target: Vector3): void {
    this.spin.stop();
    this.glide.stop();
    if (this.still) {
      this.guide(to, target);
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
    const narrow = Math.min(1, this.camera.aspect);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.backdrop?.fit(this.camera.aspect);
    // 进出全屏后画面宽窄变了，船占的宽度不变
    const away = narrow / Math.min(1, this.camera.aspect);
    if (away !== 1) {
      this.camera.position.sub(this.controls.target).multiplyScalar(away).add(this.controls.target);
      if (this.turn) {
        this.turn.from.radius *= away;
        this.turn.to.radius *= away;
      }
      this.controls.update();
    }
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
    if (!this.visible) {
      this.flowing = false;
      return;
    }
    if (this.turn) {
      const { from, to, target, start } = this.turn;
      const t = Math.min(1, (now - start) / (this.turn.ms ?? TURN_MS));
      const eased = t * t * (3 - 2 * t);
      if (t === 1) this.turn = undefined;
      this.guide(
        new Spherical(
          MathUtils.lerp(from.radius, to.radius, eased),
          MathUtils.lerp(from.phi, to.phi, eased),
          MathUtils.lerp(from.theta, to.theta, eased),
        ),
        target[0].clone().lerp(target[1], eased),
      );
    }
    this.coast(now);
    if (this.stale || now - this.lastFrame >= BLINK_FRAME_MS) {
      if (this.flowing) this.measure(now - this.lastFrame);
      this.stale = Boolean(this.turn ?? this.intro) || this.spin.moving || this.glide.moving;
      this.lastFrame = now;
      const height = this.renderer.domElement.height;
      if (!this.still) this.time.value = now / 1000;
      // 特效要看这一刻的航速，引擎先走
      this.thrust(now / 1000);
      if (this.pose()) this.stale = true;
      if (this.flash) {
        const t = (now - this.flash.start) / FLASH_MS;
        // 亮两下
        this.flash.mark.boost.value =
          1 + 2 * Math.sin(Math.min(1, Math.max(0, t)) * Math.PI * 2) ** 2;
        if (t >= 1) this.endFlash();
      }
      this.lights.uniforms.uPixels!.value = height / 2 / Math.tan(MathUtils.degToRad(FOV / 2));
      this.lights.uniforms.uDots!.value = this.renderer.getPixelRatio();
      this.playIntro(now);
      this.aimSun();
      this.paint();
    }
    const projecting = [...this.marks].some(
      ([kind, { group }]) => kind !== 'killmark' && group.visible,
    );
    const moving =
      this.blinking ||
      this.flash ||
      (!this.still &&
        (this.engines?.visible ||
          this.rig?.spins ||
          projecting ||
          this.turrets?.animated ||
          this.data.recipe.effects.sources.length > 0 ||
          this.effects.animated ||
          this.particles?.busy ||
          this.dust.busy ||
          this.fireworks));
    this.flowing = Boolean(this.stale || moving);
    if (this.flowing) this.frame ||= requestAnimationFrame(this.draw);
  };

  private measure(ms: number): void {
    if (!this.slow) return;
    if (document.hidden) this.slow.drop();
    else if (this.slow.add(ms)) {
      this.slow = undefined;
      this.settings.onSlow?.();
    }
  }

  private paint(): void {
    const { renderer, scene, camera, bloom, host } = this;
    if (this.cloud?.behind.visible) this.cloud.update(renderer, camera);
    renderer.autoClear = true;
    renderer.render(scene, camera);
    renderer.autoClear = false;
    bloom?.render(renderer, host.clientWidth, host.clientHeight, { scene, camera });
    if (!this.mist?.mesh.visible) return;
    // 整片船体都是亮的，参加泛光会把板缝洗没：放在泛光后面画，光晕只算它自己那一遍
    const { mask } = camera.layers;
    camera.layers.set(MIST);
    renderer.render(scene, camera);
    camera.layers.mask = mask;
  }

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

/** 船体上的光雾在第几层 */
const MIST = 2;
/** 这些东西发光：做泛光时按原来的亮度再画一遍 */
const shines = (...objects: Object3D[]): void => {
  for (const object of objects) object.traverse(({ layers }) => layers.enable(GLOW));
};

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
    bone: decal.bone,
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
