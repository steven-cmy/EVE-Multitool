/** 地图上靠近时才有的灯光、光束和飞船灯流：画法和预览的一样，数据来自打包好的文件 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  type Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
  type Texture,
} from 'three';
import type { LightsHead, ParticlesHead } from '../../../../../../scripts/map-models/alive.mjs';
import { unpackMesh } from '../../../../../../scripts/map-models/packed.mjs';
import { joinEffectMesh } from '../../../../../../scripts/model-preview/meshes.mjs';
import { EffectGroup, type Follow, Lamps, routeTexture, type TrafficSource } from '../effects';
import { LIGHT_REACH, lightMaterial } from '../materials';
import { type EffectState, type HullLight, meshKey } from '../modelApi';
import { readRoutes, spotsKey } from '../traffic';

/** 画这一帧要知道的 */
export interface AliveFrame {
  seconds: number;
  /** 关了动画：灯不闪 */
  still: boolean;
  follow?: Follow;
  /** 焦距和半径，见 view.ts；`ratio` 是像素比 */
  focal: number;
  /** 2D 的镜头退得极远，视角只有平时的这么大；3D 是 1 */
  lens: number;
  extent: number;
  ratio: number;
}

export interface AlivePart {
  object: Object3D;
  /** 有没有会动的 */
  moving: boolean;
  update(frame: AliveFrame): void;
  dispose(): void;
}

type Lookup = (path: string | undefined) => Texture | undefined;
type Clock = { value: number };

/** 航行灯在预览里最小 4 像素；地图上模型小，灯排会糊成粗线，减半 */
const DOTS = 0.5;
const NO_TRAFFIC: TrafficSource = { routes: new Map(), spots: new Map() };
const NOTHING: EffectState = {
  lights: [],
  flares: [],
  meshes: [],
  emitters: [],
  beams: [],
  traffic: [],
};

/** 只加颜色的光画在透明的画布上时，也要写透明度，不然叠到地图上就没了 */
function forCanvas(object: Object3D): void {
  object.traverse((item) => {
    if (!(item instanceof Mesh) || !(item.material instanceof ShaderMaterial)) return;
    const { material } = item;
    material.defines = { ...material.defines, ON_CANVAS: '' };
    material.blendSrcAlpha = OneFactor;
    material.blendDstAlpha = OneMinusSrcAlphaFactor;
  });
}

/** 有最小视角的光点：视角变窄时要跟着变小 */
const lensesOf = (object: Object3D): Clock[] => {
  const found: Clock[] = [];
  object.traverse((item) => {
    const { uniforms } = ((item as Mesh).material ?? {}) as Partial<ShaderMaterial>;
    if (uniforms?.uLens) found.push(uniforms.uLens as Clock);
  });
  return found;
};

function free(object: Object3D): void {
  object.traverse((item) => {
    if (!(item instanceof Mesh) && !(item instanceof Points)) return;
    item.geometry.dispose();
    (item.material as ShaderMaterial).dispose();
  });
}

/** 航行灯；能跟着骨骼走 */
function navigation(lights: HullLight[], time: Clock): Omit<AlivePart, 'dispose'> {
  const material = lightMaterial(time);
  const geometry = new BufferGeometry();
  const at = new Float32Array(lights.flatMap(({ position }) => position));
  const position = new BufferAttribute(at.slice(), 3);
  const blink = new BufferAttribute(
    Float32Array.from(
      lights.flatMap((light) => [
        light.blinkRate,
        light.blinkPhase,
        light.minScale,
        light.maxScale,
      ]),
    ),
    4,
  );
  geometry.setAttribute('position', position);
  geometry.setAttribute(
    'tint',
    new BufferAttribute(Float32Array.from(lights.flatMap(({ color }) => color)), 3),
  );
  geometry.setAttribute('blink', blink);
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 2;
  let steady = false;
  const carried = lights.flatMap(({ bone }, i) => (bone === undefined ? [] : [[i, bone] as const]));
  return {
    object: points,
    moving: lights.some(({ blinkRate }) => blinkRate > 0),
    update({ still, follow, focal, extent, ratio }) {
      const { uPixels, uReach, uDots } = material.uniforms;
      uPixels!.value = focal * ratio;
      uReach!.value = extent * LIGHT_REACH;
      uDots!.value = DOTS * ratio;
      if (still !== steady) {
        steady = still;
        lights.forEach(({ blinkRate }, i) => blink.setX(i, still ? 0 : blinkRate));
        blink.needsUpdate = true;
      }
      if (!follow || carried.length === 0) return;
      for (const [i, bone] of carried) {
        const { elements: m } = follow(bone);
        const [x, y, z] = [at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!];
        position.setXYZ(
          i,
          m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
          m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
          m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
        );
      }
      position.needsUpdate = true;
    },
  };
}

/** 特效都用同一种包法 */
function effects(
  state: EffectState,
  shapes: ReadonlyMap<string, ArrayBuffer>,
  traffic: TrafficSource,
  texture: Lookup,
  time: Clock,
): Omit<AlivePart, 'dispose'> & { drop: () => void } {
  // 不照亮船体，只是材质要这几个量
  const { uniforms } = new Lamps({ profiles: [], still: NOTHING } as never);
  const made = new EffectGroup(state, shapes, traffic, texture, time, uniforms);
  forCanvas(made.group);
  const lenses = lensesOf(made.group);
  return {
    object: made.group,
    moving: made.animated,
    update: ({ seconds, follow, lens }) => {
      for (const uniform of lenses) uniform.value = lens;
      made.update(seconds, follow);
    },
    drop: () => {
      uniforms.tLamps.value.dispose();
      uniforms.tLampProfiles.value.dispose();
    },
  };
}

/** 面片的形状换回预览认得的二进制 */
export const shapesOf = (
  heads: LightsHead['shapes'],
  bodies: readonly Uint8Array[],
): Map<string, ArrayBuffer> =>
  new Map(
    heads.map(({ areas, ...head }, i) => [
      meshKey({ geometry: String(i), mesh: 0 }),
      joinEffectMesh({ ...unpackMesh(head, bodies[i]!), areas }).buffer as ArrayBuffer,
    ]),
  );

export function lightsPart(
  { lights, flares, meshes, shapes }: LightsHead,
  bodies: readonly Uint8Array[],
  texture: Lookup,
  time: Clock,
): AlivePart {
  const glow = effects(
    { ...NOTHING, flares, meshes },
    shapesOf(shapes, bodies),
    NO_TRAFFIC,
    texture,
    time,
  );
  const lamps = lights.length > 0 ? [navigation(lights, time)] : [];
  const object = new Group().add(glow.object, ...lamps.map((part) => part.object));
  return {
    object,
    moving: glow.moving || lamps.some(({ moving }) => moving),
    update(frame) {
      glow.update(frame);
      for (const part of lamps) part.update(frame);
    },
    dispose() {
      glow.drop();
      free(object);
    },
  };
}

export function particlesPart(
  { beams, traffic }: ParticlesHead,
  bodies: readonly Uint8Array<ArrayBuffer>[],
  texture: Lookup,
  time: Clock,
): AlivePart {
  const routes = new Map(
    traffic.map(({ routes: key }) => [key, routeTexture(readRoutes(bodies[Number(key)]!))]),
  );
  const spots = new Map(
    traffic.map((item) => [spotsKey(item), new Float32Array(bodies[Number(item.spots)]!.buffer)]),
  );
  const made = effects({ ...NOTHING, beams, traffic }, new Map(), { routes, spots }, texture, time);
  return {
    ...made,
    dispose() {
      made.drop();
      free(made.object);
      for (const route of routes.values()) route.dispose();
    },
  };
}

/** 用到的贴图 */
export const partTextures = ({
  meshes = [],
  beams = [],
  traffic = [],
}: Partial<Pick<EffectState, 'meshes' | 'beams' | 'traffic'>>): string[] =>
  [
    ...meshes.flatMap((item) => ('maps' in item ? item.maps : [])),
    ...beams.flatMap(({ maps }) => maps),
    ...traffic.map(({ dot }) => dot),
  ].filter((path) => path !== null && path !== undefined);
