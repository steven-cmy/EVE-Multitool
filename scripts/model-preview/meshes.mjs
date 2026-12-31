/** 模型数据怎么接成一段二进制。不用解码库，地图上拆打包好的模型时也用 */

/** 几段数组接成一段二进制 */
export function join(parts) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    all.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offset);
    offset += part.byteLength;
  }
  return all;
}

/** 特效用的面片；顺序见 decode.mjs 的 decodeEffectMesh */
export const joinEffectMesh = ({ position, normal, tangent, uv, indices, areas }) =>
  join([
    Uint32Array.of(
      position.length / 3,
      indices.length,
      areas.length,
      ...areas.flatMap(({ start, count }) => [start, count]),
    ),
    position,
    normal,
    tangent,
    uv,
    indices,
  ]);
