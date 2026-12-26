/** 恒星、行星、卫星的 3D 预览（three.js / WebGL）。亮的地方有泛光 */
import {
  ACESFilmicToneMapping,
  HalfFloatType,
  Matrix4,
  Mesh,
  Quaternion,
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
import { type BodyData, type BodyLayer, meshOf } from './bodyApi';
import { OrbitView } from './OrbitView';
import { BLACK, type LayerContext, levelsOf, WHITE } from './shading';
import { HALO, STAR_SHADERS } from './star';

const DEG = Math.PI / 180;

/** 画不画这一层 */
export const draws = (layer: BodyLayer): boolean => layer.shader in STAR_SHADERS;

export class BodyScene extends OrbitView {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  /** 正对镜头的 */
  private readonly facing: { mesh: Mesh; at: Matrix4; inner: Matrix4 }[] = [];

  constructor(host: HTMLElement, data: BodyData, onLost: () => void) {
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
    this.build(data);
    this.start({
      home: new Spherical(3.1, 80 * DEG, 20 * DEG),
      distance: [0.75, 12],
    });
  }

  private build({ recipe, meshes, textures }: BodyData): void {
    const made = new Map<string, ReturnType<typeof makeTexture>>();
    const context: LayerContext = {
      time: this.time,
      levels: (path) => levelsOf(path ? textures.get(path) : undefined),
      texture: (path, fallback = 'black') => {
        const image = path && textures.get(path);
        if (!path || !image) return fallback === 'white' ? WHITE : BLACK;
        const texture = made.get(path) ?? makeTexture(image);
        made.set(path, texture);
        return texture;
      },
    };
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
        mesh.matrix.copy(inner);
      }
      this.scene.add(mesh);
    });
  }

  protected override prepare(): void {
    const place = new Vector3();
    const size = new Vector3();
    for (const { mesh, at, inner } of this.facing) {
      at.decompose(place, new Quaternion(), size);
      mesh.matrix.compose(place, this.camera.quaternion, size).multiply(inner);
    }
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
