/**
 * 地图用的小模型：一个网格 → 一段二进制，再 gzip。纯函数，打包脚本和浏览器共用。
 *
 * 顶点按第一次用到的顺序重排；位置和贴图坐标 16 位，存和前一个的差，低字节、高字节分开放；
 * 法线和切线各两个字节（八面体展开）；索引存“离目前最大的编号还差多少”，变长整数。
 */
const TWO = 65535;

/** 按第一次用到的顺序：新编号 → 旧编号，和旧编号 → 新编号 */
function reorder(indices, vertices) {
  const to = new Int32Array(vertices).fill(-1);
  const from = [];
  for (const i of indices) if (to[i] < 0) to[i] = from.push(i) - 1;
  return { to, from };
}

function packShorts(values, from, size) {
  const count = from.length;
  const out = new Uint8Array(count * size * 2);
  const box = [];
  for (let k = 0; k < size; k += 1) {
    let [low, high] = [Infinity, -Infinity];
    for (const i of from) {
      low = Math.min(low, values[i * size + k]);
      high = Math.max(high, values[i * size + k]);
    }
    box.push([low, high]);
    const unit = TWO / (high - low || 1);
    let last = 0;
    from.forEach((i, j) => {
      const now = Math.round((values[i * size + k] - low) * unit);
      const step = (now - last) & TWO;
      last = now;
      out[k * count + j] = step & 255;
      out[(size + k) * count + j] = step >> 8;
    });
  }
  return { bytes: out, box };
}

function unpackShorts(bytes, count, box) {
  const size = box.length;
  const out = new Float32Array(count * size);
  box.forEach(([low, high], k) => {
    const unit = (high - low) / TWO;
    let value = 0;
    for (let j = 0; j < count; j += 1) {
      value = (value + bytes[k * count + j] + bytes[(size + k) * count + j] * 256) & TWO;
      out[j * size + k] = low + value * unit;
    }
  });
  return out;
}

const fold = (a, b) => (1 - Math.abs(b)) * (a < 0 ? -1 : 1);

function packDirections(values, from, size) {
  const count = from.length;
  const out = new Int8Array(count * 2);
  from.forEach((i, j) => {
    let [x, y, z] = values.subarray(i * size, i * size + 3);
    const sum = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    [x, y, z] = [x / sum, y / sum, z / sum];
    if (z < 0) [x, y] = [fold(x, y), fold(y, x)];
    out[j] = Math.round(x * 127);
    out[count + j] = Math.round(y * 127);
  });
  return new Uint8Array(out.buffer);
}

function unpackDirections(bytes, count) {
  const signed = new Int8Array(bytes.buffer, bytes.byteOffset, count * 2);
  const out = new Float32Array(count * 3);
  for (let j = 0; j < count; j += 1) {
    let [x, y] = [signed[j] / 127, signed[count + j] / 127];
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) [x, y] = [fold(x, y), fold(y, x)];
    const long = Math.hypot(x, y, z) || 1;
    out.set([x / long, y / long, z / long], j * 3);
  }
  return out;
}

function packIndices(indices, to) {
  const out = [];
  let next = 0;
  for (const i of indices) {
    let back = next - to[i];
    if (back === 0) next += 1;
    for (; back > 127; back >>>= 7) out.push((back & 127) | 128);
    out.push(back);
  }
  return Uint8Array.from(out);
}

function unpackIndices(bytes, count) {
  const out = new Uint32Array(count);
  let [next, at] = [0, 0];
  for (let i = 0; i < count; i += 1) {
    let [back, shift, byte] = [0, 0, 0];
    do {
      byte = bytes[at++];
      back |= (byte & 127) << shift;
      shift += 7;
    } while (byte > 127);
    out[i] = next - back;
    if (back === 0) next += 1;
  }
  return out;
}

/**
 * @param mesh position 3、normal 3、tangent 4（第 4 位是副切线在哪边）、uv 2、bone 1（没有时是空的）、indices
 * @returns `head` 存进 JSON，`body` 是二进制
 */
export function packMesh({ position, normal, tangent, uv, bone, indices }) {
  const { to, from } = reorder(indices, position.length / 3);
  if (bone?.some((value) => value > 255)) throw new Error('more than 256 bones');
  const [place, map] = [packShorts(position, from, 3), packShorts(uv, from, 2)];
  const parts = [
    place.bytes,
    packDirections(normal, from, 3),
    packDirections(tangent, from, 4),
    Uint8Array.from(from, (i) => (tangent[i * 4 + 3] < 0 ? 0 : 1)),
    map.bytes,
    bone ? Uint8Array.from(from, (i) => bone[i]) : new Uint8Array(0),
    packIndices(indices, to),
  ];
  const body = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.length;
  }
  return {
    head: {
      vertices: from.length,
      indices: indices.length,
      position: place.box,
      uv: map.box,
      bones: !!bone,
    },
    body,
  };
}

export function unpackMesh({ vertices: n, indices, position, uv, bones }, body) {
  let offset = 0;
  const take = (size) => body.subarray(offset, (offset += size));
  const place = unpackShorts(take(n * 6), n, position);
  const normal = unpackDirections(take(n * 2), n);
  const along = unpackDirections(take(n * 2), n);
  const side = take(n);
  const tangent = new Float32Array(n * 4);
  for (let i = 0; i < n; i += 1) {
    tangent.set([along[i * 3], along[i * 3 + 1], along[i * 3 + 2], side[i] ? 1 : -1], i * 4);
  }
  const map = unpackShorts(take(n * 4), n, uv);
  const bone = bones ? take(n) : undefined;
  return {
    position: place,
    normal,
    tangent,
    uv: map,
    bone,
    indices: unpackIndices(body.subarray(offset), indices),
  };
}
