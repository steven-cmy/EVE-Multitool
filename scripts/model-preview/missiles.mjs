/**
 * 导弹、炸弹的弹体：尾部的光点、火焰和烟来自客户端的配方。纯函数，输入是解码后的配方。
 * 规则对照 carbonengine/trinity 的 EveMissileWarhead、Tr2GpuSharedEmitter（MIT）。
 *
 * 配方里的弹体是一个单位立方体，画成什么形状由着色器决定，它只收到长度、半径和一张展开的贴图；
 * 这里按同样的长度、半径和贴图画成圆柱。圣甲虫突破者座舱另有自己的模型，用它的。
 */
import { emitterOf } from './effects.mjs';

/** 弹药写的是命中效果，飞行中的弹体在同一个目录里 */
export const missileFile = (file) => {
  const [, folder, name] =
    /^(res:\/dx9\/model\/turret\/(?:launcher|structure)\/([a-z]+)\/)\2_impact(?:_\w+)?\.red$/i.exec(
      file ?? '',
    ) ?? [];
  return folder && `${folder}${name}_missile`.toLowerCase();
};

/** 预览里飞多快（米/秒）。烟和火焰按飞过的距离冒；真正的导弹快得多，火焰会拖到几百米以外，看不清 */
const SPEED = 200;
const SIDES = 48;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const PLAIN = { lights: [], flares: [], meshes: [], emitters: [] };

/** 离地面多高：整枚都露在地面上 */
const heightOf = ({ warheadLength, warheadRadius }) => warheadLength * 0.35 + warheadRadius;

/** 圆柱：尾部在原点，头朝 +z。贴图的 u 沿着弹身，v 绕一圈 */
export function cylinder(length, radius) {
  const position = [];
  const normal = [];
  const tangent = [];
  const uv = [];
  const index = [];
  const add = (at, out, along, map) => {
    position.push(...at);
    normal.push(...out);
    tangent.push(...along, 1);
    uv.push(...map);
    return position.length / 3 - 1;
  };
  const rim = Array.from({ length: SIDES + 1 }, (_, i) => {
    const angle = (i / SIDES) * Math.PI * 2;
    return [Math.cos(angle), Math.sin(angle), i / SIDES];
  });
  const sides = rim.map(([x, y, v]) =>
    [0, 1].map((u) => add([x * radius, y * radius, u * length], [x, y, 0], [0, 0, 1], [u, v])),
  );
  for (let i = 0; i < SIDES; i++) {
    const [[a, b], [c, d]] = [sides[i], sides[i + 1]];
    index.push(a, c, b, c, d, b);
  }
  for (const u of [0, 1]) {
    const out = [0, 0, u * 2 - 1];
    const middle = add([0, 0, u * length], out, [1, 0, 0], [u, 0]);
    const edge = rim.map(([x, y, v]) =>
      add([x * radius, y * radius, u * length], out, [1, 0, 0], [u, v]),
    );
    for (let i = 0; i < SIDES; i++) {
      index.push(middle, ...(u ? [edge[i], edge[i + 1]] : [edge[i + 1], edge[i]]));
    }
  }
  const vertices = position.length / 3;
  const floats = Float32Array.from([
    ...position,
    ...normal,
    ...tangent,
    ...uv,
    ...Array(vertices).fill(0),
  ]);
  const data = new Uint8Array(floats.byteLength + index.length * 4);
  data.set(new Uint8Array(floats.buffer));
  data.set(new Uint8Array(Uint32Array.from(index).buffer), floats.byteLength);
  return {
    data,
    info: {
      vertices,
      indices: index.length,
      areas: [{ start: 0, count: index.length / 3 }],
    },
  };
}

/** 弹体抬到地面以上，尾部对齐原点 */
export function placeBody({ data, info }, warhead) {
  const moved = data.slice();
  const at = new Float32Array(moved.buffer, 0, info.vertices * 3);
  const up = heightOf(warhead);
  let tail = Infinity;
  for (let i = 2; i < at.length; i += 3) tail = Math.min(tail, at[i]);
  for (let i = 0; i < at.length; i += 3) {
    at[i + 1] += up;
    at[i + 2] -= tail;
  }
  return { data: moved, info };
}

/** 弹体的贴图 */
export const missileTexture = (warhead) =>
  warhead.mesh.opaqueAreas[0].effect.resources.find(({ name }) => name === 'DiffuseMap')
    .resourcePath;

/** 弹体的分区：只有一张贴图，没有材质 */
export const missileArea = (albedo) => {
  const material = {
    diffuse: [1, 1, 1],
    fresnel: [0.04, 0.04, 0.04],
    dust: [0, 0, 0],
    gloss: 0.4,
  };
  return {
    index: 0,
    count: 1,
    type: 'Missile',
    heat: false,
    patterned: false,
    materials: [material, material, material, material],
    glow: [0, 0, 0],
    textures: { albedo },
  };
};

/** 尾部一闪一闪的光点，和飞行时的火焰、烟 */
export function missileEffects(warhead) {
  const up = heightOf(warhead);
  const lift = ([x, y, z]) => [x, y + up, z];
  const emitters = (warhead.particleEmitters ?? [])
    .filter((source) => source.enabled !== false)
    .map((source) => {
      const emitter = emitterOf(source, IDENTITY);
      return {
        ...emitter,
        position: lift(emitter.position),
        rate: (source.emissionDensity ?? 0) * SPEED,
        drift: [0, 0, -SPEED],
      };
    });
  return {
    lights: (warhead.spriteSet?.sprites ?? []).map((sprite) => ({
      bone: 0,
      position: lift(sprite.position ?? [0, 0, 0]),
      color: sprite.color.slice(0, 3),
      blinkRate: sprite.blinkRate ?? 0,
      blinkPhase: sprite.blinkPhase ?? 0,
      minScale: sprite.minScale ?? 1,
      maxScale: sprite.maxScale ?? 1,
    })),
    effects: { docked: PLAIN, still: PLAIN, moving: { ...PLAIN, emitters }, profiles: [] },
  };
}
