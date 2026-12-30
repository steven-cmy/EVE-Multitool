/** 恒星、行星、卫星的 3D 预览（three.js / WebGL）。亮的地方有泛光 */
import {
  ACESFilmicToneMapping,
  Color,
  HalfFloatType,
  MathUtils,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  Spherical,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { readMesh } from '../effects';
import { makeTexture, missingExtension } from '../textures';
import { UnsupportedError } from '../unsupported';
import { type BodyData, type BodyLayer, type BodyLook, meshOf } from './bodyApi';
import { OrbitView } from './OrbitView';
import { FlareSprites, flareSize, visibleShare } from './flare';
import { air, airColor, airTop, PLANET_SHADERS, type PlanetContext, SUN } from './planet';
import { BLACK, type LayerContext, levelsOf, sampleRamp, WHITE } from './shading';
import { HALO, STAR_SHADERS } from './star';
import { beforeToneMapping, toneOf } from './tones';

const triple = (value: number) => [value, value, value] as const;
const DEG = Math.PI / 180;

/** 画不画这一层；黑洞外面那层是给画面扭曲用的，没有扭曲时只是一片红 */
export const draws = ({ shader, group }: BodyLayer): boolean =>
  (shader in STAR_SHADERS || shader in PLANET_SHADERS || shader === 'atmosphere') &&
  group !== 'Wobbler';
/** 能画成云的；同一个着色器也用来画风暴行星的地表 */
const CLOUDY = ['earthlikeclouds', 'thunderstormplanet'];
const isPlanet = (layers: readonly BodyLayer[]) =>
  layers.some(({ shader }) => shader in PLANET_SHADERS);

/** 预览里的 1 是多少 AU；恒星的半径画成 0.5，按 50 万公里算 */
const AU = 0.0067;

/** 从多近开始有光晕，到多远光晕最亮 */
const FLARE_FROM = [18, 32] as const;
/** 背景最重时有多亮 */
const HAZE = 0.045;
/** 从多远开始背景染上恒星的颜色，到多近最重 */
const TINT_FROM = [9, 1.2] as const;

/** 离镜头这么近的（客户端的坐标）是包着镜头的底色 */
const NEARBY = 1000;
const placeOf = (matrix: Matrix4) => new Vector3().setFromMatrixPosition(matrix);

/** 画在天空里的天体在镜头的哪边、多远 */
const skyCenter = (layers: readonly BodyLayer[]): Vector3 | undefined =>
  layers
    .map(({ facing, matrix }) => placeOf(new Matrix4().fromArray(facing ?? matrix)))
    .find((place) => place.length() > NEARBY);
const skyFrame = (center: Vector3): Matrix4 => {
  const size = 1 / center.length();
  return new Matrix4()
    .makeScale(size, size, size)
    .multiply(new Matrix4().makeTranslation(center.clone().negate()));
};

export class BodyScene extends OrbitView {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private flare?: FlareSprites;
  /** 画在天空里的底色，一直包着镜头 */
  private readonly around: Mesh[] = [];
  /** 正对镜头的 */
  private readonly facing: { mesh: Mesh; at: Matrix4; inner: Matrix4 }[] = [];

  private readonly glare = { value: 0 };
  /** 恒星把周围染成什么颜色 */
  private haze?: Color;
  /** 是不是行星、卫星：恒星在远处照着它 */
  private readonly lit: boolean;

  constructor(host: HTMLElement, data: BodyData, look: BodyLook, onLost: () => void) {
    super(host, onLost);
    const { renderer, scene, camera } = this;
    const missing = missingExtension(renderer, data.textures.values());
    if (missing) {
      this.dispose();
      throw new UnsupportedError(`missing ${missing}`);
    }
    renderer.setClearColor(0x000000, 1);
    renderer.toneMapping = ACESFilmicToneMapping;
    this.composer = new EffectComposer(
      renderer,
      new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }),
    );
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), 0.35, 0.6, 1);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.lit = isPlanet(data.recipe.layers);
    const from = data.recipe.skyBound ? skyCenter(data.recipe.layers) : undefined;
    if (from) {
      this.build(data, skyFrame(from));
      // 客户端里镜头永远在原点；把天体挪到原点，镜头就在反方向的 1 处
      this.start({
        home: new Spherical().setFromVector3(from.clone().normalize().negate()),
        distance: [0.35, 1.6],
        swing: 0.45,
      });
      return;
    }
    if (this.lit) {
      this.buildPlanet(data, look);
      const ringed = data.recipe.layers.some(({ shader }) => shader === 'rings');
      this.start({
        home: new Spherical(ringed ? 11 : 5.2, 76 * DEG, -18 * DEG),
        distance: [1.25, 40],
        slide: true,
      });
      return;
    }
    this.build(data);
    // 浅色恒星的盘面本来就亮，只让边缘和光刺泛光
    const tone = toneOf(data.recipe.file);
    if (tone) {
      const bright = beforeToneMapping(new Color(tone.surface[2]));
      this.bloom.threshold = Math.max(1, 1.1 * Math.max(bright.x, bright.y, bright.z));
      this.haze = new Color(...tone.haze).multiplyScalar(HAZE);
      this.scene.background = new Color();
    }
    this.start({
      home: new Spherical(3.1, 80 * DEG, 20 * DEG),
      distance: [0.75, 40],
      slide: true,
    });
  }

  private contextOf({ textures, recipe }: BodyData): LayerContext {
    const made = new Map<string, ReturnType<typeof makeTexture>>();
    return {
      time: this.time,
      glare: this.glare,
      levels: (path) => levelsOf(path ? textures.get(path) : undefined),
      sample: (path, at) => sampleRamp(path ? textures.get(path) : undefined, at),
      tone: toneOf(recipe.file),
      texture: (path, fallback = 'black') => {
        const image = path && textures.get(path);
        if (!path || !image) return fallback === 'white' ? WHITE : BLACK;
        const texture = made.get(path) ?? makeTexture(image);
        made.set(path, texture);
        return texture;
      },
    };
  }

  private addFlare({ recipe: { flare }, meshes }: BodyData, context: LayerContext): void {
    if (!flare) return;
    const white = (path: string | undefined) => context.texture(path, 'white');
    this.flare = new FlareSprites(flare, meshes.get(`${flare.geometry}#0`)!, white);
    this.scene.add(...this.flare.meshes);
  }

  private buildPlanet(data: BodyData, look: BodyLook): void {
    const { recipe, meshes } = data;
    const context: PlanetContext = {
      ...this.contextOf(data),
      heights: recipe.heights.map((path) => path ?? undefined),
      seed: look.seed ?? 0,
      air: airColor(recipe.layers.find(({ shader }) => shader === 'atmosphere')),
      populated: Boolean(look.populated),
    };
    this.addFlare(data, context);
    const hue = recipe.layers.find(({ maps }) => maps.GroundScattering2)?.maps.GroundScattering2;
    const ball = new SphereGeometry(1, 96, 64);
    let airs = 0;
    recipe.layers.forEach((layer, i) => {
      const { shader } = layer;
      // 大气有里外两层，外面那层就够；光环分前后两半，这里一次画完
      if (shader === 'atmosphere' && airs++ > 0) return;
      if (shader === 'rings' && layer.params.IsBack?.[0] === 1) return;
      const inAir = shader === 'atmosphere';
      const material = inAir
        ? air(layer, context, hue)
        : shader === 'sunwhisps' && layer.maps.ColorRampMap
          ? STAR_SHADERS[shader]!(layer, context)
          : PLANET_SHADERS[shader]?.(layer, context);
      if (!material) return;
      const geometry = inAir ? ball : readMesh(meshes.get(meshOf(layer))!, layer.area, layer.count);
      const mesh = new Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      const cloud = CLOUDY.includes(shader) && layer.blend !== 'solid';
      if (inAir) mesh.matrix.makeScale(...triple(airTop(layer)));
      else if (cloud) mesh.matrix.makeScale(...triple(1.003 + i * 0.0004));
      else if (shader !== 'rings') mesh.matrix.fromArray(layer.matrix);
      mesh.renderOrder = layer.blend === 'solid' ? 0 : shader === 'rings' ? 50 : i + 1;
      this.scene.add(mesh);
    });
  }

  /** @param sky 画在天空里的：客户端的坐标 → 预览的坐标 */
  private build(data: BodyData, sky?: Matrix4): void {
    const { recipe, meshes } = data;
    const context = this.contextOf(data);
    this.addFlare(data, context);
    const ramp = recipe.layers.find(({ shader }) => shader === 'suncorona')?.maps.ColorRampMap;
    recipe.layers.forEach((layer, i) => {
      const { shader } = layer;
      // 光晕自己没有颜色条，用日冕的
      if (shader === 'sunflare' && ramp) layer.maps.ColorRampMap = ramp;
      const geometry = readMesh(meshes.get(meshOf(layer))!, layer.area, layer.count);
      const mesh = new Mesh(geometry, STAR_SHADERS[shader]!(layer, context));
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = layer.blend === 'solid' ? 0 : i + 1;
      const inner = new Matrix4().fromArray(layer.matrix);
      if (sky) {
        this.scene.add(mesh);
        const at = new Matrix4().fromArray(layer.facing ?? layer.matrix);
        if (layer.facing) {
          // 没写位置的在天体中间
          const free = placeOf(at).length() < NEARBY;
          at.premultiply(sky);
          if (free) at.setPosition(0, 0, 0);
          this.facing.push({ mesh, at, inner });
        } else if (placeOf(at).length() < NEARBY) {
          mesh.matrix.extractRotation(at).scale(new Vector3(50, 50, 50));
          mesh.material.depthTest = false;
          // 铺满整个画面的，照原样会盖住别的
          (mesh.material.uniforms.uBrightness as { value: number }).value *= 0.4;
          mesh.renderOrder = -1;
          this.around.push(mesh);
        } else {
          mesh.matrix.multiplyMatrices(sky, at);
        }
        return;
      }
      if (shader === 'sunflare') {
        this.facing.push({ mesh, at: new Matrix4().makeScale(HALO, HALO, HALO), inner });
      } else if (shader === 'suntexturedflare') {
        // 圆锥压平成一个圆，放在恒星中间
        inner.premultiply(new Matrix4().makeScale(1, 1, 0));
        this.facing.push({ mesh, at: new Matrix4(), inner });
        mesh.material.depthTest = false;
      } else if (layer.facing) {
        this.facing.push({ mesh, at: new Matrix4().fromArray(layer.facing), inner });
      } else {
        // 日冕画在更大的球上，大多少写在参数里
        if (shader === 'suncorona')
          inner.scale(new Vector3(...triple(layer.params.Scale?.[0] ?? 1.1)));
        mesh.matrix.copy(inner);
      }
      this.scene.add(mesh);
    });
  }

  protected override prepare(): void {
    if (this.flare && this.lit) {
      const { position } = this.camera;
      // 行星挡住恒星的部分
      const share = visibleShare(SUN, (ray) => {
        const along = position.dot(ray);
        return along < 0 && position.lengthSq() - along * along < 1;
      });
      this.flare.update(this.camera, SUN, flareSize(1), share);
    } else if (this.flare) {
      // 照 Jita 太阳的录像：远处只有一团光和光条，看不清表面；能看出圆盘时光晕退掉
      const away = this.camera.position.length();
      this.glare.value = MathUtils.smoothstep(away, ...FLARE_FROM);
      const direction = this.camera.position.clone().negate().normalize();
      this.flare.update(this.camera, direction, flareSize(away * AU), this.glare.value * 0.8);
    }
    this.tint();
    for (const mesh of this.around) mesh.matrix.setPosition(this.camera.position);
    const place = new Vector3();
    const size = new Vector3();
    for (const { mesh, at, inner } of this.facing) {
      at.decompose(place, new Quaternion(), size);
      mesh.matrix.compose(place, this.camera.quaternion, size).multiply(inner);
    }
  }

  /** 离恒星越近，背景越像它的颜色 */
  private tint(): void {
    if (!this.haze) return;
    const near = MathUtils.smoothstep(-this.camera.position.length(), -TINT_FROM[0], -TINT_FROM[1]);
    (this.scene.background as Color).copy(this.haze).multiplyScalar(near);
  }

  protected render(): void {
    this.composer.render();
  }

  protected resized(width: number, height: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
  }

  override dispose(): void {
    this.composer?.dispose();
    super.dispose();
  }
}
