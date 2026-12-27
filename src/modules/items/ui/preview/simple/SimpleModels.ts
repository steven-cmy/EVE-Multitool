/**
 * 把客户端里的低精度模型和天体画到别的画布上，星系内地图用。模型在 `preload` 或第一次要画的时候下载；
 * 没下载完、没有或者读不了时 `draw` 返回 false，由调用的一方画图标。
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  type Material,
  Matrix4,
  Mesh,
  OrthographicCamera,
  Quaternion,
  Scene,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { getSdeRecord } from '@/core/sde/queries';
import { decode } from '../decoder';
import { loadTexture, type ModelRecipe } from '../modelApi';
import { makeTexture, missingExtension } from '../textures';
import { ballColor, ballGeometry, hullColor, type SimpleArea } from './simpleMaterials';

export type { SimpleArea };

type Vec3 = readonly [number, number, number];

/** 用哪个模型，摆在哪里；不写位置的在正中，保持原来的大小和朝向 */
export interface SimplePart {
  graphicID: number;
  /** 行星、卫星、恒星：半径 1 的球，`graphicID` 是配方，`pattern` 是花纹 */
  ball?: { pattern?: number };
  at?: Vec3;
  scale?: number;
  rotation?: readonly [number, number, number, number];
}

export interface SimpleItem {
  parts: readonly SimplePart[];
  /** 中心在画面里的位置和半径，像素 */
  x: number;
  y: number;
  radius: number;
  /** 半径在模型里是多长 */
  extent: number;
  /** 光从哪边来 */
  light: Vec3;
}

export interface SimplePose {
  right: Vec3;
  up: Vec3;
  /** 朝向观察者 */
  toward: Vec3;
}

export interface SimpleRecipe {
  areas: SimpleArea[];
  geometry: ModelRecipe['geometry'];
}
interface Model {
  geometry: BufferGeometry;
  materials: Material[];
}

/** 画的范围比半径大多少：有的模型伸出去一截 */
const MARGIN = 1.35;
/** 贴图最多用多大的 */
const TEXTURE = 1024;

/** 二进制的顺序见 scripts/model-preview/decode.mjs 的 decodeGeometry */
export function simpleGeometry(
  { vertices, indices, areas }: ModelRecipe['geometry'],
  data: ArrayBuffer,
  used: readonly Pick<SimpleArea, 'index' | 'count'>[],
): BufferGeometry {
  const geometry = new BufferGeometry();
  let offset = 0;
  for (const [name, size] of [
    ['position', 3],
    ['normal', 3],
    ['tangent', 4],
    ['uv', 2],
  ] as const) {
    // 切线用不上
    if (name !== 'tangent')
      geometry.setAttribute(
        name,
        new BufferAttribute(new Float32Array(data, offset, vertices * size), size),
      );
    offset += vertices * size * 4;
  }
  // 骨骼编号用不上
  offset += vertices * 4;
  geometry.setIndex(new BufferAttribute(new Uint32Array(data, offset, indices), 1));
  used.forEach(({ index, count }, material) => {
    for (const range of areas.slice(index, index + count)) {
      geometry.addGroup(range.start * 3, range.count * 3, material);
    }
  });
  return geometry;
}

const graphicOf = async (graphicID: number) => {
  const graphic = await getSdeRecord('graphics', graphicID);
  if (!graphic) throw new Error(`no such graphic: ${graphicID}`);
  return graphic;
};

const keyOf = ({ graphicID, ball }: SimplePart): string =>
  ball ? `${graphicID}+${ball.pattern}` : String(graphicID);

export class SimpleModels {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly sun = { uSun: { value: new Vector3() } };
  private readonly ball = ballGeometry();
  /** 还没读完的是 `loading`，没有或读不了的是 `none` */
  private readonly models = new Map<string, Model | 'loading' | 'none'>();
  private readonly textures = new Map<string, Promise<Texture>>();
  private readonly abort = new AbortController();
  private size = '';
  private lost = false;

  /** @param onChange 又有模型能画了，或者都画不了了 */
  constructor(private readonly onChange: () => void) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    const { renderer } = this;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setScissorTest(true);
    renderer.domElement.addEventListener('webglcontextlost', this.onLost);
  }

  /** 不等画到就开始下载；上次没读成的再试一次 */
  preload(parts: readonly SimplePart[]): void {
    if (this.lost) return;
    for (const part of parts) {
      const key = keyOf(part);
      if (this.models.get(key) === 'none') this.models.delete(key);
    }
    for (const part of parts) this.model(part);
  }

  draw(
    context: CanvasRenderingContext2D,
    view: { width: number; height: number },
    pose: SimplePose,
    { parts, x, y, radius, extent, light }: SimpleItem,
  ): boolean {
    if (this.lost) return false;
    const found = parts.map((part) => this.model(part));
    if (!found.every((model) => model !== undefined)) return false;
    // 只画看得见的那一块
    const reach = radius * MARGIN;
    const [left, top] = [Math.max(0, Math.floor(x - reach)), Math.max(0, Math.floor(y - reach))];
    const width = Math.min(view.width, Math.ceil(x + reach)) - left;
    const height = Math.min(view.height, Math.ceil(y + reach)) - top;
    if (width <= 0 || height <= 0) return true;

    const { renderer, camera, scene } = this;
    const size = `${view.width}x${view.height}`;
    if (size !== this.size) {
      this.size = size;
      renderer.setSize(view.width, view.height, false);
    }
    const unit = extent / radius;
    const toward = new Vector3(...pose.toward);
    camera.left = (left - x) * unit;
    camera.right = (left + width - x) * unit;
    camera.top = (y - top) * unit;
    camera.bottom = (y - top - height) * unit;
    camera.near = 0;
    camera.far = extent * MARGIN * 4;
    camera.position.copy(toward).multiplyScalar(extent * MARGIN * 2);
    camera.quaternion.setFromRotationMatrix(
      new Matrix4().makeBasis(new Vector3(...pose.right), new Vector3(...pose.up), toward),
    );
    camera.updateProjectionMatrix();
    this.sun.uSun.value.set(...light);

    const group = new Group();
    parts.forEach((part, i) => {
      const { geometry, materials } = found[i]!;
      const mesh = new Mesh(geometry, geometry.groups.length > 0 ? materials : materials[0]);
      if (part.at) mesh.position.set(...part.at);
      if (part.scale) mesh.scale.setScalar(part.scale);
      if (part.rotation) mesh.quaternion.copy(new Quaternion(...part.rotation));
      group.add(mesh);
    });
    scene.add(group);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.render(scene, camera);
    scene.remove(group);

    const canvas = renderer.domElement;
    const ratio = renderer.getPixelRatio();
    const [w, h] = [width * ratio, height * ratio];
    context.drawImage(canvas, 0, canvas.height - h, w, h, left, top, width, height);
    return true;
  }

  dispose(): void {
    this.lost = true;
    this.abort.abort();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
    for (const model of this.models.values()) {
      if (typeof model === 'string') continue;
      model.geometry.dispose();
      for (const material of model.materials) material.dispose();
    }
    for (const texture of this.textures.values()) {
      void texture.then((made) => made.dispose()).catch(() => {});
    }
    this.ball.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private readonly onLost = () => {
    this.lost = true;
    this.onChange();
  };

  /** 没读过的开始读 */
  private model(part: SimplePart): Model | undefined {
    const { graphicID, ball } = part;
    const key = keyOf(part);
    const known = this.models.get(key);
    if (known) return typeof known === 'string' ? undefined : known;
    this.models.set(key, 'loading');
    (ball ? this.loadBall(graphicID, ball.pattern) : this.load(graphicID)).then(
      (model) => {
        if (this.abort.signal.aborted) return;
        this.models.set(key, model);
        this.onChange();
      },
      (error: unknown) => {
        if (this.abort.signal.aborted) return;
        this.models.set(key, 'none');
        console.warn(`[model preview] no simple model for graphic ${key}:`, error);
      },
    );
    return undefined;
  }

  private async loadBall(recipe: number, pattern?: number): Promise<Model> {
    const [file, map] = await Promise.all([
      graphicOf(recipe),
      pattern ? graphicOf(pattern) : undefined,
    ]);
    const ball = await decode('ball', file.graphicFile, map?.graphicFile);
    this.abort.signal.throwIfAborted();
    const [image, ramp] = await Promise.all([
      this.texture(ball.map),
      ball.ramp ? this.texture(ball.ramp) : undefined,
    ]);
    return { geometry: this.ball, materials: [ballColor(ball, image, ramp, this.sun)] };
  }

  private async load(graphicID: number): Promise<Model> {
    const { recipe, geometry } = await decode('simple', await graphicOf(graphicID));
    this.abort.signal.throwIfAborted();
    const paths = new Set(
      recipe.areas.flatMap(({ textures }) => Object.values(textures) as string[]),
    );
    const textures = new Map(
      await Promise.all(
        [...paths].map(async (path): Promise<[string, Texture]> => [
          path,
          await this.texture(path),
        ]),
      ),
    );
    const look = (path: string | undefined) => (path ? textures.get(path) : undefined);
    return {
      geometry: simpleGeometry(recipe.geometry, geometry, recipe.areas),
      materials: recipe.areas.map((area) => hullColor(area, look, this.sun)),
    };
  }

  /** 几个模型常用同一张 */
  private texture(path: string): Promise<Texture> {
    let job = this.textures.get(path);
    if (!job) {
      job = loadTexture(path, this.abort.signal, TEXTURE).then((image) => {
        const missing = missingExtension(this.renderer, [image]);
        if (missing) throw new Error(`missing ${missing}`);
        return makeTexture(image);
      });
      // 失败的不留，下次重试
      job.catch(() => this.textures.delete(path));
      this.textures.set(path, job);
    }
    return job;
  }
}
