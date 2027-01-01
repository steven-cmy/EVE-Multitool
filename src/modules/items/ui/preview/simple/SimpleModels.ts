/**
 * 把模型和天体画到别的画布上，星系内地图用。有打包好的数据时先用小的，靠近了换清楚的；
 * 没有时用客户端里的低精度模型。模型在 `preload` 或第一次要画的时候下载；
 * 没下载完、没有或者读不了时 `draw` 返回 false，由调用的一方画图标。
 */
import {
  ACESFilmicToneMapping,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { LightsHead, ParticlesHead } from '../../../../../../scripts/map-models/alive.mjs';
import type { BoardsHead } from '../../../../../../scripts/map-models/boards.mjs';
import type {
  MapPackIndex,
  MeshHead,
  MotionHead,
} from '../../../../../../scripts/map-models/build.mjs';
import type { Ball } from '../../../../../../scripts/model-preview/balls.mjs';
import type { ShowKind } from '../../../../../../scripts/model-preview/shows.mjs';
import { decode } from '../decoder';
import { loadTexture, type ModelRecipe } from '../modelApi';
import { makeTexture, missingExtension } from '../textures';
import { type AlivePart, lightsPart, particlesPart, partTextures } from './AliveParts';
import { Bloom } from './Bloom';
import { Boards } from './Boards';
import { Copies, type CrowdItem, type CrowdView, placeWide, posed, seenFrom } from './crowd';
import { ballTextures, fullBall, graphicOf, keyOf } from './files';
import { areaGeometry, hullMesh, type HullShape, hullShape, type Motion } from './hullMesh';
import { loadPackBytes, loadPackFile } from './pack';
import {
  ballTextureSize,
  ALIVE_FROM,
  BALL_TEXTURE,
  EFFECT_TEXTURE,
  MOST_TEXTURE,
  FIRST_TEXTURE,
  type ModelQuality,
  PICTURE_TEXTURE,
  STILL_AT,
  type Wanted,
  wantedFor,
} from './quality';
import {
  ballColor,
  ballGeometry,
  hullColor,
  type SimpleArea,
  type SunUniform,
} from './simpleMaterials';
import { type Basket, Shelf, Slot } from './slots';
import { SunShadow } from './SunShadow';
import { MapShows, type ShowState } from './MapShows';
import { type Framed, placeCamera, regionOf, type SimplePose, turned } from './view';
import { Warmer } from './warm';

export type { CrowdItem, CrowdView, SimpleArea, SimplePose };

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

export interface SimpleItem extends Framed {
  parts: readonly SimplePart[];
  /** 光从哪边来 */
  light: Vec3;
  /** 直射光剩下几成 */
  sun: number;
  /** 画面里最大的那两个，可以有灯光、粒子和动画 */
  alive?: boolean;
  /** 哪个实体；海报从第几张开始看它 */
  id?: number;
  /** 从正上方看，牌子只剩一条线 */
  flat?: boolean;
  /** 星门牌子的 `usage` → 图：客户端贴图的路径、图片的网址，或打包好的图标的名字 */
  signs?: Readonly<Record<number, string>>;
  /** 不放宣传海报 */
  noPosters?: boolean;
}

/** 地图的画面大小和焦距 */
export interface SimpleView {
  width: number;
  height: number;
  focal: number;
  /** 视角是平时的几成；不给时是 1。2D 用极窄的视角当正交 */
  lens?: number;
}

export interface SimpleRecipe {
  areas: SimpleArea[];
  geometry: ModelRecipe['geometry'];
}

/** 能画的一份：几何、材质和骨骼 */
interface Body {
  geometry: BufferGeometry;
  materials: Material[];
  rest?: MeshHead['rig'];
  /** 打包好的读不了，用的是低精度的；不再换更清楚的 */
  fallback?: boolean;
}

/** 靠近才有的几部分；名字和画质的设置相同 */
const PARTS = ['lights', 'particles', 'extras'] as const;
type PartName = (typeof PARTS)[number];
/** 光雾和光片也算灯光 */
const allowed = (quality: ModelQuality, name: PartName): boolean =>
  quality[name] && (name !== 'extras' || quality.lights);

/** 一种模型 */
interface Entry {
  body: Slot<Body>;
  /** 上次画它是第几帧 */
  frame: number;
  /** 靠近时要过的最大一档贴图；拉远不往回换 */
  texture: number;
  motion: Slot<Motion>;
  parts: Record<PartName, Slot<AlivePart>>;
  boards: Slot<Boards>;
  actor?: { body: Body; motion?: Motion } & ReturnType<typeof hullMesh>;
  /** 一次画很多个时用 */
  copies?: Copies;
}

/** 低精度模型的贴图最多用多大的 */
const TEXTURE = 1024;
/** 全挡住时直射光留两成：完全没有光时，没有灯的模型看不出形状 */
const SHADOW = 0.2;
/** 解码最大的模型要 2 GB 内存：手机、平板和内存小的电脑不试。只有 Chromium 说得出内存多大 */
const roomy = (): boolean =>
  !window.matchMedia?.('(pointer: coarse)').matches &&
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) >= 8;
/** 牌子的图留这么多张，再多就释放好一会儿没用过的 */
const PICTURES = 48;
/** 好一会儿是多少帧 */
const STALE_FRAMES = 300;
/** 很多个一起画时，最大的这么多个有灯光和粒子 */
const CROWD_ALIVE = 2;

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

export class SimpleModels {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera();
  private readonly sun: SunUniform = {
    uSun: { value: new Vector3() },
    uShade: { value: 1 },
    tSun: { value: null },
    uSunView: { value: new Matrix4() },
    uSunStep: { value: 0 },
  };
  private shadow?: SunShadow;
  private readonly ball = ballGeometry();
  private readonly entries = new Map<string, Entry>();
  private readonly images = new Shelf<Texture>((texture) => texture.dispose());
  private readonly shapes = new Shelf<HullShape>(({ geometry }) => geometry.dispose());
  private readonly time = { value: 0 };
  /** 牌子和海报的图 */
  private readonly pictures = new Map<string, { slot: Slot<Texture>; frame: number }>();
  private readonly signs = new Scene();
  private bloom?: Bloom;
  private readonly warmer: Warmer;
  /** 按按钮放的特效 */
  private readonly shows: MapShows;
  /** 这一批要换上的模型；都有了就清空，下一批重新数 */
  private readonly batch = new Set<Entry>();
  private frame = 0;
  private size = '';
  private lost = false;
  private stirring = false;

  /**
   * @param onChange 又有模型能画了，或者都画不了了
   * @param pack 打包好的数据，没有时用低精度的
   */
  constructor(
    private readonly onChange: () => void,
    private readonly pack: MapPackIndex | undefined,
    private quality: ModelQuality,
    private readonly onShow?: (id: number, state: ShowState | undefined) => void,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    const { renderer } = this;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // three 画过一次才换成透明的；第一帧先清再画，不设就是一整块黑的
    renderer.setClearColor(0x000000, 0);
    // 特效和预览一样；船体和天体自己处理颜色，不受影响
    renderer.toneMapping = ACESFilmicToneMapping;
    // 泛光和牌子接着画在同一块上
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.domElement.addEventListener('webglcontextlost', this.onLost);
    this.warmer = new Warmer(renderer, this.scene, this.camera);
    this.shows = new MapShows(
      this.time,
      (images) => {
        const missing = missingExtension(renderer, images);
        if (missing) throw new Error(`missing ${missing}`);
      },
      (id, state) => {
        onShow?.(id, state);
        this.onChange();
      },
    );
  }

  /** 按了某个实体的特效按钮 */
  press(id: number, kind: ShowKind): void {
    if (this.lost) this.onShow?.(id, 'failed');
    else this.shows.press(id, kind, !this.quality.motion);
  }

  /** 换了星系：只留下还在的实体上的特效 */
  keepShows(has: (id: number) => boolean): void {
    this.shows.keep(has);
  }

  /** 每座空间站自己的外观；和物品类型相同的不写 */
  lookOfStation(id: number): number | undefined {
    return this.pack?.stations.looks[id];
  }

  /** 换画质：画面里的接着画旧的，新的到齐后换掉；不在画面里的马上释放 */
  setQuality(quality: ModelQuality): void {
    this.quality = quality;
    for (const [key, entry] of this.entries) {
      entry.texture = 0;
      if (entry.frame < this.frame) {
        this.free(entry);
        this.entries.delete(key);
        continue;
      }
      if (!quality.motion) entry.motion.clear();
      for (const name of PARTS) if (!allowed(quality, name)) entry.parts[name].clear();
      if (!quality.boards) entry.boards.clear();
    }
    if (!quality.boards) this.dropPictures(() => true);
    if (!quality.extras) {
      this.bloom?.dispose();
      this.bloom = undefined;
    }
    this.onChange();
  }

  /** 新的一帧开始 */
  begin(): void {
    this.frame++;
    this.stirring = false;
    this.time.value = this.quality.motion ? performance.now() / 1000 : STILL_AT;
    this.shows.sweep();
  }

  /** 这一帧画的东西里有没有会动的 */
  get moving(): boolean {
    return this.stirring;
  }

  /** 有没有正在下载的；下完或没下成时会调 onChange */
  busy(): boolean {
    const slots = [...this.entries.values()].flatMap(({ body, motion, parts, boards }) => [
      body,
      motion,
      boards,
      ...Object.values(parts),
    ]);
    return (
      slots.some(({ busy }) => busy) || [...this.pictures.values()].some(({ slot }) => slot.busy)
    );
  }

  /** 现在画的话画得出来 */
  ready(parts: readonly SimplePart[]): boolean {
    return !this.lost && parts.every((part) => this.entries.get(keyOf(part))?.body.value);
  }

  /** 还只能画图标的模型：这一批一共几个，好了几个；没有时是 undefined。换更清楚的不算 */
  get progress(): { done: number; total: number } | undefined {
    const waiting = ({ body }: Entry) => body.busy && !body.value;
    for (const entry of this.entries.values()) if (waiting(entry)) this.batch.add(entry);
    const left = [...this.batch].filter(waiting).length;
    if (left) return { done: this.batch.size - left, total: this.batch.size };
    this.batch.clear();
    return undefined;
  }

  /** 不等画到就开始下载；上次没读成的再试一次 */
  preload(parts: readonly SimplePart[]): void {
    if (this.lost) return;
    for (const part of parts) {
      this.entry(part).body.retry();
      this.body(part, 0);
    }
  }

  draw(
    context: CanvasRenderingContext2D,
    view: SimpleView,
    pose: SimplePose,
    item: SimpleItem,
  ): boolean {
    if (this.lost) return false;
    const { parts } = item;
    const found = parts.map((part) => this.body(part, item.radius));
    if (!found.every((body) => body !== undefined)) return false;
    const [only] = parts;
    const alive =
      parts.length === 1 && only && !only.ball && item.alive ? this.liven(only, item.radius) : undefined;
    const lit = !!alive && alive.length > 0;
    const playing = parts.length === 1 ? this.shows.at(item.id) : undefined;
    const wide = playing ? playing.reach / item.extent : 0;
    const region = regionOf(view, item, view.focal, lit, wide);
    if (!region) return true;

    const { renderer, camera, scene } = this;
    const size = `${view.width}x${view.height}`;
    if (size !== this.size) {
      this.size = size;
      renderer.setSize(view.width, view.height, false);
    }
    // 只有一个的不转模型，转镜头：特效都按没转过的算
    const seen =
      parts.length === 1 && only?.rotation
        ? turned(pose, item.light, only.rotation)
        : { pose, light: item.light };
    placeCamera(camera, view, region, seen.pose, item, view.focal, wide);
    this.sun.uSun.value.set(...seen.light);
    this.sun.uShade.value = SHADOW + (1 - SHADOW) * item.sun;

    const group = new Group();
    let boards: Boards | undefined;
    parts.forEach((part, i) => {
      const body = found[i]!;
      if (parts.length === 1) {
        const actor = this.actor(this.entry(part), body);
        if (alive) {
          this.stir(actor, alive, view, item);
          boards = this.hang(part, item, actor.follow);
        }
        group.add(actor.mesh, ...(alive ?? []).map(({ object }) => object));
        return;
      }
      const mesh = new Mesh(body.geometry, body.materials);
      if (part.at) mesh.position.set(...part.at);
      if (part.scale) mesh.scale.setScalar(part.scale);
      if (part.rotation) mesh.quaternion.set(...part.rotation);
      group.add(mesh);
    });
    if (playing) {
      const { motion } = this.quality;
      playing.show.update(camera, !motion);
      group.add(playing.show.group);
      if (motion) this.stirring = true;
    }
    this.sun.uSunStep.value = 0;
    if (alive && this.quality.lights) {
      const { mesh, rig } = this.entry(only!).actor!;
      group.remove(mesh);
      this.shadow ??= new SunShadow();
      this.shadow.cast(renderer, mesh, this.sun, !!rig?.moves && this.quality.motion);
      group.add(mesh);
    }
    scene.add(group);
    const { left, top, width, height } = region;
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.clear();
    renderer.render(scene, camera);
    scene.remove(group);
    if (alive && this.quality.extras && item.radius >= ALIVE_FROM) {
      this.bloom ??= new Bloom();
      this.bloom.render(renderer, width, height);
    }
    // 牌子不参加泛光，否则白色的标志会糊掉
    if (boards) {
      this.signs.add(boards.object);
      renderer.render(this.signs, camera);
      this.signs.remove(boards.object);
    }

    const canvas = renderer.domElement;
    const ratio = renderer.getPixelRatio();
    const [w, h] = [width * ratio, height * ratio];
    context.drawImage(canvas, 0, canvas.height - h, w, h, left, top, width, height);
    return true;
  }

  /** 模型最远的一点离原点多远（米）；没有打包数据时不知道 */
  reachOf(graphicID: number): number | undefined {
    return this.pack?.hulls[this.pack.looks[graphicID]?.hull ?? '']?.reach;
  }

  /**
   * 一次画完一个场景里的全部模型，按深度遮挡，铺满整张画面。返回画出来的；别的由调用的一方画图标。
   * 光从正上方来。不画影子和信息牌。
   */
  crowd(
    context: CanvasRenderingContext2D,
    view: CrowdView,
    pose: SimplePose,
    items: readonly CrowdItem[],
  ): ReadonlySet<number> {
    const drawn = new Set<number>();
    if (this.lost) return drawn;
    const kinds = new Map<number, CrowdItem[]>();
    for (const item of items) {
      const same = kinds.get(item.graphicID);
      if (same) same.push(item);
      else kinds.set(item.graphicID, [item]);
    }
    const ready = [...kinds].flatMap(([graphicID, same]) => {
      const part = { graphicID };
      // 几个共用一份，按最大的那个选精细度
      const body = this.body(part, Math.max(...same.map(({ radius }) => radius)));
      return body ? [{ part, same, body, entry: this.entry(part) }] : [];
    });
    if (!ready.length) return drawn;

    const { renderer, camera, scene } = this;
    const { width, height, lens } = view;
    const size = `${width}x${height}`;
    if (size !== this.size) {
      this.size = size;
      renderer.setSize(width, height, false);
    }
    const shown = ready.flatMap(({ same }) => same);
    const reach = Math.max(...shown.map(({ at, extent }) => Math.hypot(...at) + extent));
    placeWide(camera, view, pose, reach);
    this.sun.uSun.value.set(0, 1, 0);
    this.sun.uShade.value = 1;
    this.sun.uSunStep.value = 0;

    const nearest = new Set(
      shown
        .filter(({ radius }) => radius >= ALIVE_FROM)
        .sort((a, b) => b.radius - a.radius)
        .slice(0, CROWD_ALIVE),
    );
    const alive: { item: CrowdItem; parts: AlivePart[] }[] = [];
    const group = new Group();
    for (const { part, same, body, entry } of ready) {
      const actor = this.actor(entry, body);
      for (const item of same) {
        drawn.add(item.id);
        if (!nearest.has(item)) continue;
        const parts = this.liven(part, item.radius);
        this.stir(actor, parts, { focal: view.focal, lens }, item);
        alive.push({ item, parts });
      }
      if (actor.rig) group.add(...posed(actor.mesh, same));
      else {
        entry.copies ??= new Copies();
        group.add(entry.copies.show(body.geometry, body.materials, same));
      }
    }
    scene.add(group);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.clear();
    renderer.render(scene, camera);
    scene.remove(group);
    for (const { item, parts } of alive) {
      if (!parts.length) continue;
      // 接着用刚才的深度，被挡住的灯看不见
      const own = new Group().add(...parts.map(({ object }) => object));
      scene.add(own);
      renderer.render(scene, seenFrom(camera, item));
      scene.remove(own);
    }
    if (alive.length && this.quality.extras) {
      this.bloom ??= new Bloom();
      this.bloom.render(renderer, width, height);
    }
    const canvas = renderer.domElement;
    context.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, width, height);
    return drawn;
  }

  /** 释放上一帧没有用到的模型；换房间以后用 */
  trim(): void {
    for (const [key, entry] of this.entries) {
      if (entry.frame >= this.frame) continue;
      this.free(entry);
      this.entries.delete(key);
    }
  }

  dispose(): void {
    this.lost = true;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
    for (const entry of this.entries.values()) this.free(entry);
    this.entries.clear();
    this.dropPictures(() => true);
    this.shows.dispose();
    this.bloom?.dispose();
    this.shadow?.dispose();
    this.ball.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private readonly onLost = () => {
    this.lost = true;
    this.onChange();
  };

  private free(entry: Entry): void {
    entry.actor?.rig?.skeleton.dispose();
    entry.actor = undefined;
    entry.copies?.dispose();
    entry.copies = undefined;
    entry.body.clear();
    entry.motion.clear();
    for (const name of PARTS) entry.parts[name].clear();
    entry.boards.clear();
  }

  private entry(part: SimplePart): Entry {
    const key = keyOf(part);
    let entry = this.entries.get(key);
    if (!entry) {
      const failing = (what: string, error: unknown) => {
        console.warn(`[model preview] no simple model for graphic ${key} (${what}):`, error);
        this.onChange();
      };
      const slot = <T>() => new Slot<T>(() => this.onChange(), failing);
      entry = {
        body: slot(),
        motion: slot(),
        parts: { lights: slot(), particles: slot(), extras: slot() },
        boards: slot(),
        frame: 0,
        texture: 0,
      };
      this.entries.set(key, entry);
    }
    return entry;
  }

  private actor(entry: Entry, body: Body): NonNullable<Entry['actor']> {
    const motion = entry.motion.value;
    if (entry.actor?.body !== body || entry.actor.motion !== motion) {
      entry.actor?.rig?.skeleton.dispose();
      const made = hullMesh(body.geometry, body.materials, body.rest, motion);
      entry.actor = { body, motion, ...made };
    }
    return entry.actor;
  }

  /** 灯光、粒子和动画：到齐了的先画，没有的去下载 */
  private liven(part: SimplePart, radius: number): AlivePart[] {
    const entry = this.entry(part);
    const look = this.pack?.looks[part.graphicID];
    const hull = look && this.pack!.hulls[look.hull];
    if (!hull || entry.body.value?.fallback) return [];
    const wanted = wantedFor(this.quality, look, hull, radius, false);
    const { motion } = wanted;
    const size = Math.min(EFFECT_TEXTURE, MOST_TEXTURE[this.quality.textures]);
    if (motion) {
      entry.motion.want(motion, async ({ signal }) => {
        const { head, parts } = await loadPackFile<MotionHead>(motion, look.hull, signal);
        return { clips: head.clips, samples: new Float32Array(parts[0]!.buffer) };
      });
    }
    return PARTS.flatMap((name) => {
      const file = wanted[name];
      const made =
        file &&
        entry.parts[name].want(`${file}@${size}`, (basket) =>
          this.part(name, file, look.hull, size, basket),
        );
      return made ? [made] : [];
    });
  }

  private async part(
    name: PartName,
    file: NonNullable<Wanted[PartName]>,
    hull: string,
    size: number,
    basket: Basket,
  ): Promise<AlivePart> {
    const { head, parts } = await loadPackFile<LightsHead | ParticlesHead>(
      file,
      hull,
      basket.signal,
    );
    const textures = await this.textures(partTextures(head), size, basket);
    basket.signal.throwIfAborted();
    const made =
      name === 'particles'
        ? particlesPart(head as ParticlesHead, parts, textures, this.time)
        : lightsPart(head as LightsHead, parts, textures, this.time);
    basket.own(() => made.dispose());
    await this.warmer.compile(made.object, basket.signal);
    await this.warmer.turn(basket.signal);
    return made;
  }

  /** 牌子和海报，换成这个实体的图 */
  private hang(
    part: SimplePart,
    { id = 0, radius, flat = false, signs, noPosters }: SimpleItem,
    follow: ReturnType<typeof hullMesh>['follow'],
  ): Boards | undefined {
    const entry = this.entry(part);
    const look = this.pack?.looks[part.graphicID];
    const hull = look && this.pack!.hulls[look.hull];
    const file =
      hull && !entry.body.value?.fallback
        ? wantedFor(this.quality, look, hull, radius, flat).boards
        : undefined;
    const boards =
      file &&
      entry.boards.want(file, async (basket) => {
        const { head } = await loadPackFile<BoardsHead>(file, look!.hull, basket.signal);
        const made = new Boards(head);
        basket.own(() => made.dispose());
        await this.warmer.compile(made.object, basket.signal);
        return made;
      });
    if (!boards) return undefined;
    const seconds = this.quality.motion ? this.time.value : undefined;
    const turning = boards.show({ id, signs, posters: !noPosters, seconds, follow }, (name) =>
      this.picture(name),
    );
    if (turning) this.stirring = true;
    return boards;
  }

  private picture(name: string): Texture | undefined {
    let picture = this.pictures.get(name);
    if (!picture) {
      const oldest = this.frame - STALE_FRAMES;
      if (this.pictures.size >= PICTURES) this.dropPictures(({ frame }) => frame < oldest);
      const slot = new Slot<Texture>(
        () => this.onChange(),
        // 这一块空着
        (_, error) => console.warn(`[model preview] no picture ${name}:`, error),
      );
      picture = { slot, frame: 0 };
      this.pictures.set(name, picture);
    }
    picture.frame = this.frame;
    return picture.slot.want(name, (basket) => this.loadPicture(name, basket));
  }

  private async loadPicture(name: string, basket: Basket): Promise<Texture> {
    if (name.startsWith('res:/')) {
      return (await this.textures([name], PICTURE_TEXTURE, basket))(name)!;
    }
    let texture: Texture;
    const sign = this.pack?.signs?.[name];
    if (sign?.kind === 'raw') {
      const body = await loadPackBytes(sign.file, name, basket.signal);
      texture = new DataTexture(body as Uint8Array<ArrayBuffer>, sign.width, sign.height);
    } else if (sign) {
      const body = await loadPackBytes(sign.file, name, basket.signal);
      // 不乘透明度：着色器自己乘
      const image = await createImageBitmap(new Blob([body as Uint8Array<ArrayBuffer>]), {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
      basket.own(() => image.close());
      texture = new Texture(image);
    } else if (name.startsWith('https://')) {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = name;
      await image.decode();
      texture = new Texture(image);
    } else throw new Error('not in the packed models');
    texture.flipY = false;
    texture.generateMipmaps = true;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    basket.own(() => texture.dispose());
    await this.warmer.upload(texture, basket.signal);
    return texture;
  }

  private dropPictures(which: (picture: { frame: number }) => boolean): void {
    for (const [name, picture] of this.pictures) {
      if (!which(picture)) continue;
      picture.slot.clear();
      this.pictures.delete(name);
    }
  }

  /** 摆到这一刻的样子 */
  private stir(
    { rig, follow }: NonNullable<Entry['actor']>,
    parts: AlivePart[],
    { focal, lens = 1 }: Pick<SimpleView, 'focal' | 'lens'>,
    { extent }: Pick<SimpleItem, 'extent'>,
  ): void {
    const { motion } = this.quality;
    const seconds = this.time.value;
    if (motion) rig?.update(seconds);
    const ratio = this.renderer.getPixelRatio();
    for (const part of parts) {
      part.update({ seconds, still: !motion, follow, focal, lens, extent, ratio });
    }
    if (motion && (rig?.moves || parts.some(({ moving }) => moving))) this.stirring = true;
  }

  /** 现在能画的；不够清楚的同时去下载。`radius` 是画面上的半径 */
  private body(part: SimplePart, radius: number): Body | undefined {
    const entry = this.entry(part);
    entry.frame = this.frame;
    const { body } = entry;
    if (body.value?.fallback) return body.value;
    const { graphicID, ball } = part;
    const ratio = this.renderer.getPixelRatio();
    /** 只往大换；换过设置后重新算 */
    const sized = (texture: number) => (entry.texture = Math.max(entry.texture, texture));
    if (ball) {
      const packed = this.pack?.balls[graphicID];
      if (!packed) return body.want('low', (basket) => this.lowBall(graphicID, ball, basket));
      const wanted = sized(ballTextureSize(radius * ratio, this.quality.textures));
      const texture = body.value ? wanted : FIRST_TEXTURE;
      return body.want(`ball@${texture}`, async (basket) =>
        this.paintBall(await fullBall(packed, ball.pattern), texture, basket),
      );
    }
    const look = this.pack?.looks[graphicID];
    const hull = look && this.pack!.hulls[look.hull];
    if (!hull) return body.want('low', (basket) => this.low(graphicID, basket));
    const wanted = wantedFor(this.quality, look, hull, part.at ? 0 : radius, false, ratio);
    const most = sized(wanted.texture);
    const texture = body.value ? most : FIRST_TEXTURE;
    return body.want(`${wanted.mesh}@${texture}`, async (basket) => {
      try {
        return await this.packed(look, wanted.mesh, texture, basket);
      } catch (error) {
        // 更清楚的没下载成，接着用现在的
        if (basket.signal.aborted || body.value) throw error;
        console.warn(`[model preview] packed model ${graphicID} is off:`, error);
        return { ...(await this.low(graphicID, basket)), fallback: true };
      }
    });
  }

  private async packed(
    look: MapPackIndex['looks'][number],
    mesh: string,
    size: number,
    basket: Basket,
  ): Promise<Body> {
    const paths = look.areas.flatMap(({ textures }) => Object.values(textures));
    const [shape, textures] = await Promise.all([
      basket.take(this.shapes, mesh, async (signal) => {
        const { head, parts } = await loadPackFile<MeshHead>(mesh, look.hull, signal);
        return hullShape(head, parts[0]!);
      }),
      this.textures(paths, size, basket),
    ]);
    const body = {
      ...this.painted(areaGeometry(shape, look.areas), look.areas, textures, basket),
      rest: shape.rig,
    };
    return this.warm(body, basket);
  }

  /** 备好了再换上 */
  private async warm(body: Body, { signal }: Basket): Promise<Body> {
    const { renderer, warmer, quality } = this;
    const { mesh, rig } = hullMesh(body.geometry, body.materials, body.rest);
    const jobs = [warmer.compile(mesh, signal)];
    // 靠近时的影子和泛光也一起备好
    if (body.geometry !== this.ball && quality.lights) {
      const { object, within } = (this.shadow ??= new SunShadow()).warm(renderer, mesh);
      jobs.push(warmer.compile(object, signal, within));
    }
    if (!this.bloom && quality.extras) {
      this.bloom = new Bloom();
      for (const { object, within } of this.bloom.warm(renderer)) {
        // 换画质时会释放它，不跟着这个模型取消
        jobs.push(warmer.compile(object, new AbortController().signal, within));
      }
    }
    try {
      await Promise.all(jobs);
      await warmer.turn(signal);
    } finally {
      rig?.skeleton.dispose();
    }
    return body;
  }

  private painted(
    geometry: BufferGeometry,
    areas: SimpleArea[],
    textures: (path: string | undefined) => Texture | undefined,
    basket: Basket,
  ): Body {
    basket.signal.throwIfAborted();
    const materials = areas.map((area) => hullColor(area, textures, this.sun));
    basket.own(() => {
      geometry.dispose();
      for (const material of materials) material.dispose();
    });
    return { geometry, materials };
  }

  private async paintBall(ball: Ball, size: number, basket: Basket): Promise<Body> {
    const { map, ramp } = ball;
    const textures = await this.textures(ballTextures(ball), size, basket);
    basket.signal.throwIfAborted();
    const material = ballColor(ball, textures(map)!, textures(ramp), this.sun);
    basket.own(() => material.dispose());
    return this.warm({ geometry: this.ball, materials: [material] }, basket);
  }

  private async lowBall(
    recipe: number,
    { pattern }: NonNullable<SimplePart['ball']>,
    basket: Basket,
  ): Promise<Body> {
    const [file, map] = await Promise.all([
      graphicOf(recipe),
      pattern ? graphicOf(pattern) : undefined,
    ]);
    const ball = await decode('ball', file.graphicFile, map?.graphicFile);
    return this.paintBall(ball, BALL_TEXTURE, basket);
  }

  private async low(graphicID: number, basket: Basket): Promise<Body> {
    const { recipe, geometry } = await decode('simple', await graphicOf(graphicID), roomy());
    const paths = recipe.areas.flatMap(({ textures }) => Object.values(textures) as string[]);
    const textures = await this.textures(paths, TEXTURE, basket);
    const shape = simpleGeometry(recipe.geometry, geometry, recipe.areas);
    return this.warm(this.painted(shape, recipe.areas, textures, basket), basket);
  }

  /** 几个模型常用同一张；全部到齐才返回 */
  private async textures(
    paths: readonly string[],
    size: number,
    basket: Basket,
  ): Promise<(path: string | undefined) => Texture | undefined> {
    const loaded = await Promise.all(
      [...new Set(paths)].map(async (path): Promise<[string, Texture]> => {
        const texture = await basket.take(this.images, `${path}@${size}`, async (signal) => {
          const image = await loadTexture(path, signal, size);
          const missing = missingExtension(this.renderer, [image]);
          if (missing) throw new Error(`missing ${missing}`);
          const made = makeTexture(image);
          try {
            await this.warmer.upload(made, signal);
          } catch (error) {
            made.dispose();
            throw error;
          }
          return made;
        });
        return [path, texture];
      }),
    );
    const found = new Map(loaded);
    return (path) => (path ? found.get(path) : undefined);
  }
}
