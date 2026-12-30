/** 用 CarbonEngineJS 读客户端的配方（.black）和模型（.gr2） */
// 配方里的对象按类名创建，要先登记这些类
import '@carbonenginejs/runtime/trinity';
import '@carbonenginejs/runtime/audio';
import '@carbonenginejs/runtime/sof';
import '@carbonenginejs/runtime/sof/data';
import { CjsBlackFormat } from '@carbonenginejs/runtime/blue/formats/black';
import { CjsGr2Format } from '@carbonenginejs/runtime/resource/formats/gr2';
import { joinEffectMesh, join } from './meshes.mjs';
import { rigOf } from './rig.mjs';

/** 配方 → 普通对象 */
export const decodeBlack = (body) =>
  JSON.parse(
    JSON.stringify(CjsBlackFormat.read(new Uint8Array(body)).object, (_key, value) => {
      if (ArrayBuffer.isView(value)) return Array.from(value);
      // JSON 写不了 BigInt
      return typeof value === 'bigint' ? Number(value) : value;
    }),
  );

/** 切线加第四位：副切线在哪一边。没有切线的全是 0 */
function withSide(vertices, normal, tangent, binormal) {
  const tangent4 = new Float32Array(vertices * 4);
  if (!normal || !tangent || !binormal) return tangent4;
  for (let i = 0; i < vertices; i++) {
    const [nx, ny, nz] = [normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]];
    const [tx, ty, tz] = [tangent[i * 3], tangent[i * 3 + 1], tangent[i * 3 + 2]];
    const side =
      (ny * tz - nz * ty) * binormal[i * 3] +
      (nz * tx - nx * tz) * binormal[i * 3 + 1] +
      (nx * ty - ny * tx) * binormal[i * 3 + 2];
    tangent4.set([tx, ty, tz, side < 0 ? -1 : 1], i * 4);
  }
  return tangent4;
}

const meshesIn = (raw) => (raw.fileInfo ?? raw).Meshes ?? [];

/** 每个顶点烧到多少：写在顶点颜色里，越黑越重。模型没有顶点颜色时全部烧到。解码库的普通输出里没有 */
export function burntOf(raw, vertices) {
  const points =
    meshesIn(raw).find((mesh) => mesh?.PrimaryVertexData?.Vertices?.length > 0)?.PrimaryVertexData
      .Vertices ?? [];
  return Float32Array.from(
    { length: vertices },
    (_, i) => 1 - (points[i]?.DiffuseColor0?.[0] ?? 0),
  );
}

/**
 * 模型 → 一段二进制和它的说明。只取最高一级精细度。
 * 顺序：位置 3、法线 3、切线 4（第四位是副切线方向）、贴图坐标 2、骨骼编号 1，要烧痕的再加 1（0 完好，1 烧到），
 * 都是 float32；然后是 uint32 三角形索引；有骨骼动画的，最后是动画的 float32 采样（见 rig.mjs）。
 * @param clipNames 取哪几段动画，不传是舰船的
 * @param only 只要跟着这根骨骼的面，并且不要动画
 * @param burnt 要不要每个顶点烧到多少
 */
export function decodeGeometry(body, clipNames, only, burnt = false) {
  const raw = CjsGr2Format.readRaw(new Uint8Array(body));
  const file = CjsGr2Format.read(raw, { unpackTangents: true });
  // 模型是按哪个姿势做的：有的和骨骼写的静止姿势不一样，解码库的普通输出里没有
  const bound = (raw.fileInfo ?? raw).Models?.[0]?.Skeleton?.Bones ?? [];
  file.models?.[0]?.skeleton?.bones.forEach((bone, i) => {
    bone.inverse = bound[i]?.InverseWorldTransform;
  });
  const mesh = file.meshes[0];
  const { position, normal, tangent, binormal, texcoord0 } = mesh.vertex;
  const vertices = position.length / 3;
  const { blendIndice } = mesh.vertex;
  const wanted = only && mesh.boneBindings.findIndex(({ name }) => name === only);
  const faces = only
    ? mesh.indexBuffer.filter((_, i, all) => blendIndice[all[i - (i % 3)] * 4] === wanted)
    : mesh.indexBuffer;
  if (only && faces.length === 0) throw new Error(`no part ${only}`);
  const rig = !only && blendIndice && rigOf(file, CjsGr2Format.curves, clipNames);
  const parts = [
    Float32Array.from(position),
    Float32Array.from(normal),
    withSide(vertices, normal, tangent, binormal),
    Float32Array.from(texcoord0),
    // 一个顶点只跟一根骨骼
    Float32Array.from({ length: vertices }, (_, i) => blendIndice?.[i * 4] ?? 0),
    ...(burnt ? [burntOf(raw, vertices)] : []),
    Uint32Array.from(faces),
    ...(rig ? [rig.data] : []),
  ];
  // 分区起点按三角形计，下一个分区的起点就是这个分区的终点
  const starts = only ? [0] : mesh.indices.map((area) => area.firstElement);
  const triangles = faces.length / 3;
  return {
    rig: rig ? rig.info : undefined,
    data: join(parts),
    info: {
      vertices,
      ...(burnt && { burnt: true }),
      indices: faces.length,
      areas: starts.map((start, i) => ({ start, count: (starts[i + 1] ?? triangles) - start })),
    },
  };
}

/** 名字结尾的数字：屏幕上不超过这么多像素时用这一级；没写的总能用 */
const lodOf = (name) => Number(/LOD[ _]?(\d+)$/i.exec(name ?? '')?.[1] ?? Infinity);

/** 各分区的起点和三角形数；起点按三角形计，下一个分区的起点就是这个分区的终点 */
const areasOf = (mesh) => {
  const starts = mesh.indices.map((area) => area.firstElement);
  const triangles = mesh.indexBuffer.length / 3;
  return starts.map((start, i) => ({ start, count: (starts[i + 1] ?? triangles) - start }));
};

/** 一个网格的各样数据，分开放；没有的填 0 */
function arraysOf(mesh) {
  const { position, normal, tangent, binormal, texcoord0 } = mesh.vertex;
  const vertices = position.length / 3;
  return {
    position: Float32Array.from(position),
    normal: normal?.length ? Float32Array.from(normal) : new Float32Array(vertices * 3),
    tangent: withSide(vertices, normal, tangent, binormal),
    uv: texcoord0?.length ? Float32Array.from(texcoord0) : new Float32Array(vertices * 2),
    indices: Uint32Array.from(mesh.indexBuffer),
    areas: areasOf(mesh),
  };
}

/**
 * 模型的各级精细度，从高到低，地图打包用。`read` 才把那一级取出来：最大的模型一级就有几百 MB。
 * `bindings` 是那一级自己的骨骼编号对应骨架里的第几根，各级不一样；`rig` 见 rig.mjs，没有动画的没有。
 */
export function decodeLevels(body) {
  const raw = CjsGr2Format.readRaw(new Uint8Array(body));
  const file = CjsGr2Format.read(raw, { unpackTangents: true });
  const bound = (raw.fileInfo ?? raw).Models?.[0]?.Skeleton?.Bones ?? [];
  const bones = file.models?.[0]?.skeleton?.bones ?? [];
  bones.forEach((bone, i) => {
    bone.inverse = bound[i]?.InverseWorldTransform;
  });
  const byName = new Map(bones.map((bone, i) => [bone.name, i]));
  const rig = file.meshes[0].vertex.blendIndice && rigOf(file, CjsGr2Format.curves);
  return {
    rig: rig || undefined,
    levels: file.meshes.map((mesh) => ({
      lod: lodOf(mesh.name),
      triangles: mesh.indexBuffer.length / 3,
      read() {
        const { blendIndice, position } = mesh.vertex;
        const skinned = rig && blendIndice;
        return {
          ...arraysOf(mesh),
          ...(skinned && {
            // 一个顶点只跟一根骨骼
            bone: Uint32Array.from(
              { length: position.length / 3 },
              (_, i) => blendIndice[i * 4] ?? 0,
            ),
            bindings: (mesh.boneBindings ?? []).map(({ name }) => byName.get(name) ?? 0),
          }),
        };
      },
    })),
  };
}

/** 特效用的面片，各样数据分开放 */
export function effectMeshOf(body, index) {
  const file = CjsGr2Format.read(new Uint8Array(body), { unpackTangents: true });
  const mesh = file.meshes[index];
  if (!mesh) throw new Error(`no mesh ${index}`);
  return arraysOf(mesh);
}

/**
 * 特效用的面片 → 一段二进制。开头是 uint32：顶点数、索引数、分区数、各分区的起点和三角形数；
 * 然后是 float32 的位置 3、法线 3、切线 4、贴图坐标 2（没有的填 0），最后是 uint32 三角形索引。
 */
export function decodeEffectMesh(body, index) {
  return joinEffectMesh(effectMeshOf(body, index));
}

/** 沿路线走的光点：每个点依次是位置 4（第四位是第几条路线）、贴图坐标 4，都是 float32 */
export function decodeSpots(body, index) {
  const mesh = meshesIn(CjsGr2Format.readRaw(new Uint8Array(body)))[index];
  const points = mesh?.PrimaryVertexData?.Vertices ?? [];
  if (points.length === 0) throw new Error(`no spots in mesh ${index}`);
  const all = new Float32Array(points.length * 8);
  points.forEach(({ Position, TextureCoordinates0 }, i) => {
    all.set(Array.from(Position).slice(0, 4), i * 8);
    all.set(Array.from(TextureCoordinates0).slice(0, 4), i * 8 + 4);
  });
  return new Uint8Array(all.buffer);
}

/** 摆好了不动的粒子：每个顶点是一颗。各个量按在配方里的编号排在贴图坐标里 */
export function decodeStill(body) {
  const points = meshesIn(CjsGr2Format.readRaw(new Uint8Array(body)))[0]?.PrimaryVertexData
    ?.Vertices;
  if (!points?.length) throw new Error('no particles in the mesh');
  return points.map((point) => ({
    position: Array.from(point.Position).slice(0, 3),
    extra: [0, 1, 2, 3, 4].map((n) =>
      [point[`TextureCoordinates${n}`] ?? []].flatMap((v) => (v.length ? [...v] : v)),
    ),
  }));
}

/**
 * 三级战略巡洋舰：单个子系统模型里的顶点编号 → 拼好的模型里的编号。按贴图坐标和位置对应，
 * 对不上的是 undefined（拼合时被去掉的面）。
 * @param offset 这个子系统在拼好的模型里的位置
 */
export function matchVertices(whole, part, offset) {
  const vertexOf = (body) =>
    CjsGr2Format.read(new Uint8Array(body), { unpackTangents: true }).meshes[0].vertex;
  const [to, from] = [vertexOf(whole), vertexOf(part)];
  const key = ({ texcoord0 }, i) => `${texcoord0[i * 2]},${texcoord0[i * 2 + 1]}`;
  const near = new Map();
  for (let i = 0; i < to.position.length / 3; i++) {
    const at = key(to, i);
    if (!near.has(at)) near.set(at, []);
    near.get(at).push(i);
  }
  return Array.from({ length: from.position.length / 3 }, (_, i) => {
    let best;
    let least = 0.25;
    for (const n of near.get(key(from, i)) ?? []) {
      const away = [0, 1, 2].reduce(
        (sum, k) => sum + (from.position[i * 3 + k] + offset[k] - to.position[n * 3 + k]) ** 2,
        0,
      );
      if (away < least) [best, least] = [n, away];
    }
    return best;
  });
}
