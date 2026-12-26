/** 用 CarbonEngineJS 读客户端的配方（.black）和模型（.gr2） */
// 配方里的对象按类名创建，要先登记这些类
import '@carbonenginejs/runtime/trinity';
import '@carbonenginejs/runtime/audio';
import '@carbonenginejs/runtime/sof';
import '@carbonenginejs/runtime/sof/data';
import { CjsBlackFormat } from '@carbonenginejs/runtime/blue/formats/black';
import { CjsGr2Format } from '@carbonenginejs/runtime/resource/formats/gr2';
import { rigOf } from './rig.mjs';

/** 配方 → 普通对象 */
export const decodeBlack = (body) =>
  JSON.parse(
    JSON.stringify(CjsBlackFormat.read(new Uint8Array(body)).object, (_key, value) =>
      ArrayBuffer.isView(value) ? Array.from(value) : value,
    ),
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

/**
 * 模型 → 一段二进制和它的说明。只取最高一级精细度。
 * 顺序：位置 3、法线 3、切线 4（第四位是副切线方向）、贴图坐标 2、骨骼编号 1，都是 float32；然后是 uint32
 * 三角形索引；有骨骼动画的，最后是动画的 float32 采样（见 rig.mjs）。
 */
export function decodeGeometry(body) {
  const file = CjsGr2Format.read(new Uint8Array(body), { unpackTangents: true });
  const mesh = file.meshes[0];
  const { position, normal, tangent, binormal, texcoord0 } = mesh.vertex;
  const vertices = position.length / 3;
  const { blendIndice } = mesh.vertex;
  const rig = blendIndice && rigOf(file, CjsGr2Format.curves);
  const parts = [
    Float32Array.from(position),
    Float32Array.from(normal),
    withSide(vertices, normal, tangent, binormal),
    Float32Array.from(texcoord0),
    // 一个顶点只跟一根骨骼
    Float32Array.from({ length: vertices }, (_, i) => blendIndice?.[i * 4] ?? 0),
    Uint32Array.from(mesh.indexBuffer),
    ...(rig ? [rig.data] : []),
  ];
  // 分区起点按三角形计，下一个分区的起点就是这个分区的终点
  const starts = mesh.indices.map((area) => area.firstElement);
  const triangles = mesh.indexBuffer.length / 3;
  return {
    rig: rig?.info,
    data: Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))),
    info: {
      vertices,
      indices: mesh.indexBuffer.length,
      areas: starts.map((start, i) => ({ start, count: (starts[i + 1] ?? triangles) - start })),
    },
  };
}

/**
 * 特效用的面片 → 一段二进制。开头是 uint32：顶点数、索引数、分区数、各分区的起点和三角形数；
 * 然后是 float32 的位置 3、法线 3、切线 4、贴图坐标 2（没有的填 0），最后是 uint32 三角形索引。
 */
export function decodeEffectMesh(body, index) {
  const file = CjsGr2Format.read(new Uint8Array(body), { unpackTangents: true });
  const mesh = file.meshes[index];
  if (!mesh) throw new Error(`no mesh ${index}`);
  const { position, normal, tangent, binormal, texcoord0 } = mesh.vertex;
  const vertices = position.length / 3;
  const triangles = mesh.indexBuffer.length / 3;
  const starts = mesh.indices.map((area) => area.firstElement);
  const parts = [
    Uint32Array.of(
      vertices,
      mesh.indexBuffer.length,
      starts.length,
      ...starts.flatMap((start, i) => [start, (starts[i + 1] ?? triangles) - start]),
    ),
    Float32Array.from(position),
    normal?.length ? Float32Array.from(normal) : new Float32Array(vertices * 3),
    withSide(vertices, normal, tangent, binormal),
    texcoord0?.length ? Float32Array.from(texcoord0) : new Float32Array(vertices * 2),
    Uint32Array.from(mesh.indexBuffer),
  ];
  return Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
}
